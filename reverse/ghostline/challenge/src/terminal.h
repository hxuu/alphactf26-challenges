#ifndef TERMINAL_H
#define TERMINAL_H
#ifdef __cplusplus
extern "C" {
#endif
enum { TERMINAL_LEVELS=16, TERMINAL_SPACING_CM=20000, TERMINAL_TURN=16384 };
typedef struct {
    int level, x, z, speed, exit, hub_x, hub_z, yaw, last_exit, stamp, errors, event, steer;
    int seed, crossing_x, crossing_z, bearing, last_correct, height;
} TerminalRun;
typedef struct {int x,height,z;} JunctionNode;
typedef struct {unsigned char a,b;} JunctionEdge;
enum {OFFICE,CARGO,WATER,TRACK,BOOTH,SHED,CLOCK,MARKET,KILN,BUOY,STORE,GANTRY};
typedef struct {int kind,x,z,width,depth,height,turn;} JunctionProp;
typedef struct {
    const char *name,*kind;
    int node_count,edge_count,prop_count;
    const JunctionNode *nodes;
    const JunctionEdge *edges;
    const JunctionProp *props;
} Junction;
const Junction *terminal_layout(int level);
typedef struct {int x,z;} TerminalPoint;
enum { LINK_INTERVALS=32 };
int terminal_link_profile(int hx,int hz,int gate);
double terminal_link_offset(int profile,int gate,double along_cm);
/* Bearings use clockwise tenths of a degree relative to the signal. */
int terminal_signal_bearing(int yaw,double dx,double dz);
int terminal_bearing_matches(int observed,int reference);
void terminal_start(TerminalRun *run,int seed);
TerminalPoint terminal_beacon_offset(int seed,int level,int gate);
/* An arrival returns its road ID. Commit its verdict before the next move. */
int terminal_move(TerminalRun *run,int keys);
void terminal_arrive(TerminalRun *run,int correct);
void terminal_step(TerminalRun *run,int keys);
/* The same swap translates physical exit to atlas slot, or slot to exit.
   Entry -1 selects the unvisited atlas layout. All indices are zero-based. */
int terminal_gate_slot(int level,int gate,int entry);
int terminal_road(int level,int gate);
const char *terminal_name(int level,int gate);
#ifdef __cplusplus
}
#endif
#endif
