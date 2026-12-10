#include "terminal.h"
#include "dispatch.hpp"
#include <cmath>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/godot.hpp>
using namespace godot;

class FreightRecorder : public RefCounted {
    GDCLASS(FreightRecorder, RefCounted)
    TerminalRun run{};
    int arrival_road = -1;
    int observed_bearing = -1;
protected:
    static void _bind_methods(){
        ClassDB::bind_method(D_METHOD("move_car","inputs"),&FreightRecorder::move_car);
        ClassDB::bind_method(D_METHOD("stamp_arrival","correct"),&FreightRecorder::stamp_arrival);
        ClassDB::bind_method(D_METHOD("observe_signal","position","grid_rotation"),&FreightRecorder::observe_signal);
        ClassDB::bind_method(D_METHOD("record_crossing","dispatch"),&FreightRecorder::record_crossing);
        ClassDB::bind_method(D_METHOD("start_session","seed"),&FreightRecorder::start_session);
        ClassDB::bind_method(D_METHOD("beacon_offset","level","gate"),&FreightRecorder::beacon_offset);
        ClassDB::bind_method(D_METHOD("readout"),&FreightRecorder::readout);
        ClassDB::bind_method(D_METHOD("gate_slot","level","gate","entry"),&FreightRecorder::gate_slot);
        ClassDB::bind_method(D_METHOD("exit_road_id","level","gate","entry"),&FreightRecorder::exit_road_id);
        ClassDB::bind_method(D_METHOD("junction_plan","level"),&FreightRecorder::junction_plan);
        ClassDB::bind_method(D_METHOD("link_profile","hub","gate"),&FreightRecorder::link_profile);
        ClassDB::bind_method(D_METHOD("link_knots","profile","gate"),&FreightRecorder::link_knots);
    }
public:
    FreightRecorder(){terminal_start(&run,0);}
    void start_session(int seed){terminal_start(&run,seed);arrival_road=observed_bearing=-1;}
    Vector2i beacon_offset(int level,int gate) const{
        TerminalPoint p=terminal_beacon_offset(run.seed,level,gate);
        return Vector2i(p.x,p.z);
    }
    int move_car(int inputs){
        if(!run.exit)observed_bearing=-1;
        if(arrival_road<0)arrival_road=terminal_move(&run,inputs&15);
        return arrival_road;
    }
    void stamp_arrival(bool correct){
        if(arrival_road<0)return;
        terminal_arrive(&run,correct);
        arrival_road=-1;
    }
    int observe_signal(Vector3 lamp,double grid_rotation){
        if(!run.exit)return -1;
        // Unrotate the visible signal mast into the recorder's centimetre grid.
        double c=std::cos(grid_rotation),s=std::sin(grid_rotation);
        double dx=(c*lamp.x-s*lamp.z)*100-run.crossing_x;
        double dz=(s*lamp.x+c*lamp.z)*100-run.crossing_z;
        int measured=terminal_signal_bearing(run.yaw,dx,dz);
        observed_bearing=terminal_bearing_matches(measured,run.bearing)?measured:-1;
        return observed_bearing;
    }
    void record_crossing(HarbourDispatch *dispatch) const{
        if(dispatch && run.event)
            dispatch->record_crossing(Vector4i(run.crossing_x,run.crossing_z,observed_bearing,run.stamp),run.last_correct);
    }
    int gate_slot(int level,int gate,int entry) const{return terminal_gate_slot(level,gate,entry);}
    int exit_road_id(int level,int gate,int entry) const{return terminal_road(level,gate_slot(level,gate,entry));}
    int link_profile(Vector2i hub,int gate) const{
        return (unsigned)gate<8?terminal_link_profile(hub.x,hub.y,gate):0;
    }
    PackedVector2Array link_knots(int profile,int gate) const{
        PackedVector2Array points;
        if((unsigned)gate>=8 || (unsigned)profile>=64)return points;
        double length=static_cast<double>(TERMINAL_SPACING_CM)*((gate%2)?1.4142135623730951:1.0);
        int count=LINK_INTERVALS*((gate%2)?2:1);
        points.push_back(Vector2(0,32));
        for(int i=0;i<=count;i++){
            double along=4700.0+(length-9400.0)*i/count;
            points.push_back(Vector2(terminal_link_offset(profile,gate,along)*.01,along*.01));
        }
        points.push_back(Vector2(0,length*.01-32));
        return points;
    }
    Dictionary junction_plan(int level) const{
        Dictionary result;
        const Junction *p=terminal_layout(level);
        if(!p)return result;
        PackedVector3Array points;
        PackedInt32Array edges;
        Array props;
        for(int i=0;i<p->node_count;i++){
            JunctionNode n=p->nodes[i];
            points.push_back(Vector3(n.x,n.height,n.z)*0.01);
        }
        for(int i=0;i<p->edge_count;i++){
            edges.push_back(p->edges[i].a);edges.push_back(p->edges[i].b);
        }
        const char *kinds[]={"office","cargo","water","track","booth","shed","clock","market","kiln","buoy","store","gantry"};
        for(int i=0;i<p->prop_count;i++){
            JunctionProp item=p->props[i];
            Dictionary prop;
            prop["kind"]=kinds[item.kind];prop["turn"]=item.turn;
            prop["position"]=Vector3(item.x,0,item.z)*0.01;
            prop["size"]=Vector3(item.width,item.height,item.depth)*0.01;
            props.push_back(prop);
        }
        result["name"]=p->name;result["kind"]=p->kind;
        result["points"]=points;result["edges"]=edges;result["props"]=props;
        return result;
    }
    PackedInt32Array readout() const{
        PackedInt32Array result;
        int fields[]={run.level,run.x,run.z,run.speed,run.exit,run.hub_x,run.hub_z,
                      run.yaw,run.last_exit,run.stamp,run.event,run.steer,run.height};
        for(int field:fields)result.push_back(field);
        return result;
    }
};
static void start(ModuleInitializationLevel level){
    if(level==MODULE_INITIALIZATION_LEVEL_SCENE){
        GDREGISTER_CLASS(HarbourDispatch);
        GDREGISTER_CLASS(FreightRecorder);
    }
}
static void stop(ModuleInitializationLevel){}
extern "C" GDExtensionBool GDE_EXPORT meridian_init(GDExtensionInterfaceGetProcAddress get,
        GDExtensionClassLibraryPtr library,GDExtensionInitialization *initialization){
    GDExtensionBinding::InitObject init(get,library,initialization);
    init.register_initializer(start);init.register_terminator(stop);
    init.set_minimum_library_initialization_level(MODULE_INITIALIZATION_LEVEL_SCENE);
    return init.init();
}
