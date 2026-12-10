#include "terminal.h"
#include "routes.h"
#include <stdlib.h>
#include <math.h>
#include <stdint.h>
#include "junctions.inc"
const Junction *terminal_layout(int level){
    return (unsigned)level<TERMINAL_LEVELS?&layouts[level]:NULL;
}
static const unsigned char exits[TERMINAL_LEVELS][8]={
#include "terminal_exits.inc"
};
int terminal_gate_slot(int level,int gate,int entry){
    if((unsigned)level>=TERMINAL_LEVELS || (unsigned)gate>=8 || entry< -1 || entry>=8)return -1;
    if(entry<0)return gate;
    // Each authored row puts a decoy in this slot. Move that road to the
    // actual arrival spoke and keep the other seven road identities available.
    int return_slot=(level+4)%8;
    if(gate==entry)return return_slot;
    if(gate==return_slot)return entry;
    return gate;
}
int terminal_road(int level,int gate){
    return (unsigned)level<TERMINAL_LEVELS && (unsigned)gate<8?exits[level][gate]:-1;
}
const char *terminal_name(int level,int gate){
    int id=terminal_road(level,gate);return id<0?"":road_names[id];
}
static int clamp(int v,int lo,int hi){return v<lo?lo:v>hi?hi:v;}
// Centimetres, 20 Hz, and one turn = 16384. Quantize trigonometry before
// integration so the native recorder and the server take identical steps.
static const int quarter_sine[65]={
    0,402,804,1205,1606,2006,2404,2801,3196,3590,3981,4370,
    4756,5139,5520,5897,6270,6639,7005,7366,7723,8076,8423,8765,
    9102,9434,9760,10080,10394,10702,11003,11297,11585,11866,12140,12406,
    12665,12916,13160,13395,13623,13842,14053,14256,14449,14635,14811,14978,
    15137,15286,15426,15557,15679,15791,15893,15986,16069,16143,16207,16261,
    16305,16340,16364,16379,16384,
};
static int sine(int yaw){
    int angle=(unsigned)yaw%TERMINAL_TURN, phase=angle%8192;
    if(phase>4096)phase=8192-phase;
    int i=phase/64, value=quarter_sine[i];
    if(i<64)value+=(quarter_sine[i+1]-value)*(phase%64)/64;
    return angle>=8192?-value:value;
}
typedef TerminalPoint Point;
static const Point neighbors[8]={{0,1},{1,1},{1,0},{1,-1},{0,-1},{-1,-1},{-1,0},{-1,1}};
// One canonical shape for each physical road, including when entered in reverse.
int terminal_link_profile(int hx,int hz,int gate){
    Point end={hx+neighbors[gate].x,hz+neighbors[gate].z};
    int first=hx==0 && hz==0, last=end.x==0 && end.z==0;
    if(gate>=4){hx=end.x;hz=end.z;}
    uint32_t hash=(uint32_t)hx*0x85ebca6bu^(uint32_t)hz*0xc2b2ae35u^(uint32_t)(gate%4+1)*0x9e3779b9u;
    hash=(hash^(hash>>16))*0x7feb352du;
    hash^=hash>>15;
    int theme=first?gate:last?(gate+4)%8:(int)(hash&7u);
    return theme+(int)(hash&56u);
}

static const int bend_shapes[][17]={
    {0,0,2,6,12,17,20,22,23,22,19,15,10,5,2,0,0},
    {0,0,4,9,13,13,9,4,0,-5,-10,-14,-14,-10,-4,0,0},
    {0,0,-2,-7,-12,-14,-10,-3,5,12,17,18,15,9,3,0,0},
    {0,0,1,3,6,10,14,17,18,15,9,2,-3,-5,-3,0,0}
};
static double bend_sample(const int *shape,int sample){
    int i=sample/2;
    if(!(sample%2))return shape[i];
    // Catmull-Rom midpoint between two survey points.
    return (9.0*(shape[i]+shape[i+1])-shape[clamp(i-1,0,16)]-shape[clamp(i+2,0,16)])/16.0;
}
double terminal_link_offset(int profile,int gate,double along){
    double length=TERMINAL_SPACING_CM*((gate%2)?sqrt(2.0):1.0);
    double t=((gate<4?along:length-along)-4700.0)/(length-9400.0);
    if(t<=0 || t>=1)return 0;
    int sign=((profile&8)?-1:1)*(gate<4?1:-1);
    const int *shape=bend_shapes[(profile+(profile>>4))%4];
    if(gate%2){
        // The diagonal routes cross on separate decks. Both align at midspan.
        if(t>.5){t=1.0-t;if(profile&16)sign=-sign;}
        t*=2.0;
        if(t>=1)return 0;
    }
    double index=t*LINK_INTERVALS;
    int i=(int)index;
    double scale=(profile&32)?78.0:100.0;
    double a=bend_sample(shape,i),b=bend_sample(shape,i+1);
    return sign*scale*(a+(b-a)*(index-i));
}

static Point connector_road(Point p,int hx,int hz,int gate){
    Point axis=neighbors[gate];
    double unit=(gate%2)?0.7071067811865475:1.0;
    double dx=axis.x*unit,dz=axis.z*unit;
    double along=fmax(2950.0,p.x*dx+p.z*dz);
    double side=p.x*dz-p.z*dx;
    int profile=terminal_link_profile(hx,hz,gate);
    double center=terminal_link_offset(profile,gate,along);
    if(fabs(side-center)>455.0){
        // Project onto the shoulder, including both segments beside a corner.
        // A lateral clamp alone can accelerate a car sliding into a bend.
        double edge=side>center?455.0:-455.0;
        double length=TERMINAL_SPACING_CM/unit;
        int segments=LINK_INTERVALS*((gate%2)?2:1);
        double step=(length-9400.0)/segments;
        int section=(int)floor((along-4700.0)/step);
        section=clamp(section,-1,segments);
        double best=1e30,best_side=center+edge,best_along=along;
        for(int i=clamp(section-1,-1,segments);i<=clamp(section+1,-1,segments);i++){
            double a=i<0?2950.0:4700.0+i*step;
            double b=i==segments?length-2950.0:4700.0+(i+1)*step;
            double ax=terminal_link_offset(profile,gate,a)+edge;
            double bx=terminal_link_offset(profile,gate,b)+edge;
            double dx=bx-ax,dz=b-a;
            double t=fmin(1.0,fmax(0.0,((side-ax)*dx+(along-a)*dz)/(dx*dx+dz*dz)));
            double x=ax+t*dx,z=a+t*dz;
            double score=(side-x)*(side-x)+(along-z)*(along-z);
            if(score<best){best=score;best_side=x;best_along=z;}
        }
        side=best_side;along=best_along;
    }
    return (Point){(int)lround(dx*along+dz*side),(int)lround(dz*along-dx*side)};
}
TerminalPoint terminal_beacon_offset(int seed,int level,int gate){
    // The same physical light must appear on both copies of the port.
    uint32_t h=(uint32_t)seed ^ ((uint32_t)level*8u+(uint32_t)gate+1u)*0x9e3779b9u;
    h=(h^(h>>16))*0x85ebca6bu;
    h=(h^(h>>13))*0xc2b2ae35u;
    h^=h>>16;
    int along=4400+(int)(h%650u);
    int side=680+(int)((h>>12)%240u);
    if(h&0x80000000u)side=-side;
    int yaw=gate*(TERMINAL_TURN/8);
    int dx=sine(yaw),dz=sine(yaw+4096);
    return (Point){(dx*along+dz*side)/16384,(dz*along-dx*side)/16384};
}

int terminal_signal_bearing(int yaw,double dx,double dz){
    if(!isfinite(dx) || !isfinite(dz) || (dx==0 && dz==0))return -1;
    double angle=yaw*(3600.0/TERMINAL_TURN)-atan2(dx,dz)*(1800.0/acos(-1.0));
    return ((int)lround(angle)+3600)%3600;
}
int terminal_bearing_matches(int observed,int reference){
    if((unsigned)observed>=3600 || (unsigned)reference>=3600)return 0;
    int difference=abs(observed-reference);
    return difference<=1 || difference==3599;
}
static void capture_crossing(TerminalRun *r,Point local,int gate){
    Point light=terminal_beacon_offset(r->seed,r->level,gate);
    r->crossing_x=r->x;
    r->crossing_z=r->z;
    r->bearing=terminal_signal_bearing(r->yaw,light.x-local.x,light.z-local.z);
}
static int squared(Point p){return p.x*p.x+p.z*p.z;}
static Point delta(Point a,Point b){return (Point){a.x-b.x,a.z-b.z};}
static int nearest_gate(Point p){
    int gate=0,best=-2147483647;
    for(int i=0;i<8;i++){
        int dot=p.x*neighbors[i].x+p.z*neighbors[i].z;
        int score=dot*(i%2?181:256);
        if(score>best){best=score;gate=i;}
    }
    return gate;
}
// Pick the nearest accessible street centerline. The height from the preceding
// tick separates the ferry ramp and the quay even where their projections cross.
static Point junction_road(TerminalRun *r,Point p,int gate){
    const Junction *plan=terminal_layout(r->level);
    Point axis=neighbors[gate];
    int dot=p.x*axis.x+p.z*axis.z;
    int begin=(gate%2)?4525:3200;
    Point best=p;
    double best_score=1e20;
    int height=r->height;
    if(abs(height)<75){
        // Compare the spoke and inner lanes by distance to their centreline.
        double along=fmax(dot,begin)/(double)squared(axis);
        double x=along*axis.x,z=along*axis.z;
        double ex=p.x-x,ez=p.z-z,d2=ex*ex+ez*ez;
        best_score=d2+height*height;
        // The spur starts with the same rounded end as the adjoining street.
        if(d2>455.0*455.0){
            double scale=455.0/sqrt(d2);
            best=(Point){(int)lround(x+ex*scale),(int)lround(z+ez*scale)};
        }
        r->height=0;
    }
    for(int i=0;i<plan->edge_count;i++){
        JunctionNode a=plan->nodes[plan->edges[i].a],b=plan->nodes[plan->edges[i].b];
        int dx=b.x-a.x,dz=b.z-a.z;
        double t=((p.x-a.x)*(double)dx+(p.z-a.z)*(double)dz)/(dx*dx+dz*dz);
        t=fmin(1.0,fmax(0.0,t));
        int h=(int)lround(a.height+t*(b.height-a.height));
        int rise=h-height;
        if(abs(rise)>75)continue;
        double x=a.x+t*dx,z=a.z+t*dz;
        double ex=p.x-x,ez=p.z-z,d2=ex*ex+ez*ez;
        double score=d2+rise*rise;
        if(score>=best_score)continue;
        best_score=score;r->height=h;best=p;
        if(d2>395.0*395.0){
            double scale=395.0/sqrt(d2);
            best=(Point){(int)lround(x+ex*scale),(int)lround(z+ez*scale)};
        }
    }
    return best;
}
void terminal_start(TerminalRun *r,int seed){
    *r=(TerminalRun){.z=-3040,.seed=seed};
}
void terminal_arrive(TerminalRun *r,int correct){
    int gate=r->exit-1;
    r->hub_x+=neighbors[gate].x;r->hub_z+=neighbors[gate].z;
    r->last_exit=gate;
    r->last_correct=correct;
    r->errors+=!r->last_correct;
    r->exit=0;r->level++;r->event=ROAD_STAMP;
    if(r->level%4)return;
    if(r->errors){r->level-=4;r->event=CHECKPOINT_RETRY;}
    else r->event=r->level==TERMINAL_LEVELS?MANIFEST_DONE:CHECKPOINT_OK;
    r->errors=0;
}
int terminal_move(TerminalRun *r,int keys){
    r->event=0;
    if(r->level>=TERMINAL_LEVELS)return -1;
    int wheel=(!!(keys&2)-!!(keys&1))*1000;
    int rate=wheel?245:310;
    r->steer+=clamp(wheel-r->steer,-rate,rate);
    int gas=keys&4,brake=keys&8;
    if(gas && brake)r->speed-=clamp(r->speed,-10,10);
    else if(gas)r->speed=clamp(r->speed+(r->speed<0?8:3),-28,100);
    else if(brake)r->speed=clamp(r->speed-(r->speed>0?8:2),-28,100);
    else r->speed-=clamp(r->speed,-2,2);
    if(!r->speed)return -1;
    int turn=-r->steer*r->speed*(440-2*abs(r->speed))/100000;
    int bearing=r->yaw+turn/2;
    r->yaw=(unsigned)(r->yaw+turn)%TERMINAL_TURN;
    Point hub={r->hub_x*TERMINAL_SPACING_CM,r->hub_z*TERMINAL_SPACING_CM};
    Point p={r->x-hub.x+sine(bearing)*r->speed/16384,
             r->z-hub.z+sine(bearing+4096)*r->speed/16384};
    int gate=r->exit?r->exit-1:nearest_gate(p);
    Point road;
    if(r->exit)road=connector_road(p,r->hub_x,r->hub_z,gate);
    else road=junction_road(r,p,gate);
    if(squared(delta(road,p))>16 && abs(r->speed)>22)r->speed=r->speed*93/100;
    r->x=hub.x+road.x;r->z=hub.z+road.z;
    Point axis=neighbors[gate];
    int along=road.x*axis.x+road.z*axis.z;
    if(!r->exit){
        int exit_line=(gate%2)?5586:3950;
        if(along>exit_line){
            r->exit=gate+1;
            capture_crossing(r,road,gate);
        }
        return -1;
    }
    // Release the connector inside the departure line, before its inner shoulder.
    if(along<(gate%2?5303:3750)){
        r->exit=0;
        r->crossing_x=r->crossing_z=r->bearing=0;
        return -1;
    }
    Point to_next={road.x-neighbors[gate].x*TERMINAL_SPACING_CM,
                   road.z-neighbors[gate].z*TERMINAL_SPACING_CM};
    if(squared(to_next)>3380*3380)return -1;
    int slot=terminal_gate_slot(r->level,gate,(r->last_exit+4)%8);
    int road_id=terminal_road(r->level,slot);
    r->stamp=route_stamp(r->level,road_id);
    return road_id;
}

#ifndef MERIDIAN_PLAYER
void terminal_step(TerminalRun *r,int keys){
    if(terminal_move(r,keys)>=0)
        terminal_arrive(r,route_matches(r->level,r->stamp));
}
#endif
