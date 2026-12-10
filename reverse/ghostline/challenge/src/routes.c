#include "routes.h"
#include <stdlib.h>

enum RoadId {
    ANCHOR, BALLAST, BEACON, BREAKWATER, BUOY, CABLE, CAPSTAN, CHANDLER,
    COAL, COMPASS, CRANE, CUSTOMS, DERRICK, DRYDOCK, EAST, FENDER,
    FERRY, FOUNDRY, GANTRY, GRAIN, HARBOUR, IRON, KEEL, LANTERN,
    LOCK, MOORING, NORTH, PILOT, SIGNAL, TIDE, UNION, WINCH
};
const char *const road_names[32]={
    "Anchor Way","Ballast Row","Beacon Road","Breakwater","Buoy Street","Cable Street","Capstan Way","Chandler Row",
    "Coal Wharf","Compass Way","Crane Lane","Customs Road","Derrick Row","Dry Dock","East Quay","Fender Road",
    "Ferry Road","Foundry Row","Gantry Lane","Grain Wharf","Harbour Way","Iron Wharf","Keel Street","Lantern Row",
    "Lock Road","Mooring Lane","North Quay","Pilot Street","Signal Road","Tide Street","Union Wharf","Winch Lane"
};
#ifdef MERIDIAN_PLAYER
#define ROAD_PAGE(salt,seal) salt,
static const uint16_t salts[ROUTE_LEVELS]={
#include "manifest.inc"
};
#define ROUTE_SALT(level) salts[level]
#else
typedef struct { uint16_t salt,seal; } Manifest;
#define ROAD_PAGE(salt,seal) {salt,seal},
static const Manifest manifest[ROUTE_LEVELS]={
#include "manifest.inc"
};
#define ROUTE_SALT(level) manifest[level].salt
#endif
#undef ROAD_PAGE

static unsigned rotate10(unsigned v,int bits){
    return ((v<<bits)|(v>>(10-bits)))&1023;
}
int route_stamp(int level,int road){
    unsigned salt=ROUTE_SALT(level);
    unsigned x=(salt^(level*73u))&1023;
    switch(road){
    case ANCHOR: return rotate10((x+0x3cf)&1023,3)^0x3a9;
    case BALLAST: return rotate10((x+0x2fc)&1023,3)^0x25b;
    case BEACON: return rotate10((x+0x03f)&1023,4)^0x0bc;
    case BREAKWATER: return rotate10((x+0x3e4)&1023,8)^0x227;
    case BUOY: return rotate10((x+0x349)&1023,4)^0x16b;
    case CABLE: return rotate10((x+0x3a6)&1023,7)^0x283;
    case CAPSTAN: return rotate10((x+0x1d5)&1023,4)^0x349;
    case CHANDLER: return rotate10((x+0x21b)&1023,7)^0x114;
    case COAL: return rotate10((x+0x24b)&1023,2)^0x0fd;
    case COMPASS: return rotate10((x+0x0d5)&1023,1)^0x27c;
    case CRANE: return rotate10((x+0x29c)&1023,1)^0x33d;
    case CUSTOMS: return rotate10((x+0x279)&1023,9)^0x281;
    case DERRICK: return rotate10((x+0x3cc)&1023,1)^0x0ad;
    case DRYDOCK: return rotate10((x+0x252)&1023,9)^0x315;
    case EAST: return rotate10((x+0x0bc)&1023,8)^0x1e4;
    case FENDER: return rotate10((x+0x303)&1023,8)^0x1bf;
    case FERRY: return rotate10((x+0x083)&1023,7)^0x1c4;
    case FOUNDRY: return rotate10((x+0x1cb)&1023,6)^0x1e7;
    case GANTRY: return rotate10((x+0x3dc)&1023,6)^0x3c3;
    case GRAIN: return rotate10((x+0x23c)&1023,6)^0x02d;
    case HARBOUR: return rotate10((x+0x2b0)&1023,3)^0x1c2;
    case IRON: return rotate10((x+0x155)&1023,8)^0x3e3;
    case KEEL: return rotate10((x+0x1f0)&1023,3)^0x3fe;
    case LANTERN: return rotate10((x+0x066)&1023,3)^0x2ca;
    case LOCK: return rotate10((x+0x093)&1023,7)^0x006;
    case MOORING: return rotate10((x+0x1a2)&1023,9)^0x0a6;
    case NORTH: return rotate10((x+0x09d)&1023,1)^0x3c7;
    case PILOT: return rotate10((x+0x102)&1023,8)^0x387;
    case SIGNAL: return rotate10((x+0x2d4)&1023,6)^0x064;
    case TIDE: return rotate10((x+0x2f4)&1023,2)^0x0de;
    case UNION: return rotate10((x+0x0e5)&1023,4)^0x2f6;
    case WINCH: return rotate10((x+0x340)&1023,1)^0x252;
    }
    return -1;
}
#ifndef MERIDIAN_PLAYER
int route_matches(int level,int stamp){
    unsigned seal=(stamp*197u+manifest[level].salt+level*31u)&65535;
    return (seal^0x5ba7)==manifest[level].seal;
}
int route_offset(int d){
    if(d>FORK_CM/2)d=FORK_CM-d;
    if(d<=700)return 0;
    return d>=1850?540:(d-700)*540/1150;
}
static int limit(int x,int lo,int hi){return x<lo?lo:x>hi?hi:x;}

void route_step(RouteRun *r,int input){
    r->event=0;
    if(r->level==ROUTE_LEVELS)return;
    int steer=(!!(input&2))-(!!(input&1));
    int accel=(input&8)?-9:(input&4)?3:-2;
    r->velocity=limit(r->velocity+accel,0,105);
    if(!r->velocity)return;
    int d=limit(r->distance+r->velocity,0,FORK_CM);
    int half=route_offset(d);
    int travel=steer*(6+r->velocity/3);
    if(!r->side && d>=1330){
        if(abs(r->lateral+travel)<95){
            // The splitter island stops the car until the driver turns beside it.
            d=1329;half=route_offset(d);r->velocity=0;
        }else r->side=r->lateral+travel>0?1:-1;
    }
    if(r->side){
        int relative=r->lateral-r->side*route_offset(r->distance);
        if(!steer)relative=relative*4/5;
        int shoulder=limit(FORK_CM-d,0,210);
        r->lateral=r->side*half+limit(relative+travel,-shoulder,shoulder);
    }else r->lateral=limit(r->lateral+travel,-half-210,half+210);
    r->distance=d;
    if(d<FORK_CM)return;
    r->prefix=r->prefix*2+(r->side>0);
    r->fork++;r->distance=0;r->side=0;r->lateral=0;
    if(r->fork<FORKS)return;
    r->last_road=r->prefix;r->last_level=r->level;
    r->last_stamp=route_stamp(r->level,r->last_road);
    r->sector_errors+=!route_matches(r->level,r->last_stamp);
    r->prefix=0;r->fork=0;r->level++;r->event=ROAD_STAMP;
    if(r->level%4)return;
    if(r->sector_errors){
        r->level-=4;r->event=CHECKPOINT_RETRY;
    }else r->event=r->level==ROUTE_LEVELS?MANIFEST_DONE:CHECKPOINT_OK;
    r->sector_errors=0;r->velocity=0;
}
#endif
