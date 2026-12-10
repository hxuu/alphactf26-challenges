#ifndef ROUTES_H
#define ROUTES_H
#include <stdint.h>

enum { ROUTE_LEVELS=32, FORKS=5, FORK_CM=4800, PORT_FORKS=20 };
enum { ROAD_STAMP=1, CHECKPOINT_OK=2, CHECKPOINT_RETRY=3, MANIFEST_DONE=4 };
typedef struct {
    int level, fork, prefix, distance, lateral, velocity, side;
    int last_road, last_level, last_stamp, sector_errors, event;
} RouteRun;
extern const char *const road_names[32];
int route_offset(int distance);
int route_stamp(int level,int road);
int route_matches(int level,int stamp);
void route_step(RouteRun *run,int input);
#endif
