extends Node3D

const Course:=preload("res://course.gd")
const Journey:=preload("res://journey_view.gd")
const Junction:=preload("res://junction_view.gd")
var artist:=Journey.new()
var junction:=Junction.new()
var road_meshes:Dictionary={}
var junction_meshes:Dictionary={}
var apron_meshes:Dictionary={}
var vehicle_meshes:Dictionary={}
var links:Dictionary={}
var terminals:Dictionary={}
var coasts:Dictionary={}
var actors:Dictionary={}
var pending_roads:Array[Vector3i]=[]
var horns:Dictionary={}
var active_road:=Vector3i(0,0,-1)
var sounded:=false
var shore_meshes:Dictionary={}
var shore_fill:BoxMesh
var last_state:=Vector4i(999,999,-1,-1)
var previous_hub:=Vector2i.ZERO
var previous_level:=-1

func piece(parent:Node3D,mesh:Mesh)->MeshInstance3D:
	var item:=MeshInstance3D.new();item.mesh=mesh;parent.add_child(item)
	return item

func reset()->void:
	last_state=Vector4i(999,999,-1,-1)
	previous_level=-1
	pending_roads.clear();active_road=Vector3i(0,0,-1);sounded=false
	# A new session can begin at a location still visible from the old run.
	for tile in terminals.values():
		tile.queue_free()
	terminals.clear()

func show_terminal(yard,hub:Vector2i,level:int)->void:
	if terminals.has(hub) and terminals[hub].get_meta("level")==level:return
	if terminals.has(hub):terminals[hub].queue_free()
	if not junction_meshes.has(level):
		junction_meshes[level]=junction.build(yard,level)
		apron_meshes[level]=artist.build_apron(yard,level)
	var rig:=Node3D.new();add_child(rig);rig.position=Course.center(hub)
	piece(rig,junction_meshes[level]);piece(rig,apron_meshes[level])
	rig.set_meta("level",level);terminals[hub]=rig

func ensure_road(yard,key:Vector3i)->void:
	if links.has(key):return
	var hub:=Vector2i(key.x,key.y)
	var road:=Course.link(hub,key.z)
	var kind:=key.z if key.z%2 else 0
	var cache_key:=road.profile*4+kind
	if not road_meshes.has(cache_key):
		if road_meshes.size()>=48:road_meshes.erase(road_meshes.keys()[0])
		road_meshes[cache_key]=artist.build(yard,road)
	var rig:=Node3D.new();add_child(rig)
	rig.position=Course.center(hub);rig.rotation.y=Course.ROTATION+key.z*PI/4
	piece(rig,road_meshes[cache_key]);links[key]=rig
	if road.theme in [4,7]:
		if not vehicle_meshes.has(road.theme):vehicle_meshes[road.theme]=artist.build_vehicle(yard,road.theme)
		var actor:=piece(rig,vehicle_meshes[road.theme])
		var span:=artist.track_span(road)
		var center:=(span.x+span.y)*.5
		var amplitude:float=maxf(1,(span.y-span.x)*.5-12)
		var lane:=artist.vehicle_lane(road)
		actors[key]={"node":actor,"z":center,"amplitude":amplitude,"x":lane,
			"y":0.0 if road.theme==4 else -1.0,"ferry":road.theme==7,
			"phase":(key.x*13+key.y*17+key.z*7)*.71}
		if DisplayServer.get_name()!="headless":
			var horn:=AudioStreamPlayer3D.new()
			if not horns.has(road.theme):horns[road.theme]=harbour_horn(road.theme==7)
			horn.stream=horns[road.theme];horn.volume_db=-13;horn.unit_size=18;horn.max_distance=86
			actor.add_child(horn);actors[key]["horn"]=horn

func harbour_horn(ferry:bool)->AudioStreamWAV:
	var wav:=AudioStreamWAV.new()
	wav.format=AudioStreamWAV.FORMAT_16_BITS;wav.mix_rate=16000
	var length:=1.65 if ferry else 1.2
	var pcm:=PackedByteArray();pcm.resize(roundi(length*wav.mix_rate)*2)
	var fundamental:=116.5 if ferry else 246.9
	for i in pcm.size()/2:
		var t:=float(i)/wav.mix_rate
		var env:=smoothstep(0,.16,t)*(1.0-smoothstep(length-.35,length,t))
		if not ferry:env*=1.0-.95*(smoothstep(.36,.43,t)-smoothstep(.51,.58,t))
		var phase:=TAU*fundamental*t
		var wave:=sin(phase)*.52+sin(phase*1.498)*.28+sin(phase*2.01)*.14
		pcm.encode_s16(i*2,roundi(20000*env*wave))
	wav.data=pcm
	return wav

func sync(yard,s:PackedInt32Array)->void:
	var hub:=Course.hub_of(s)
	var level:=s[Course.LEVEL]
	var state:=Vector4i(hub.x,hub.y,level,s[Course.EXIT])
	if state==last_state:return
	if last_state.z>=0 and hub!=Vector2i(last_state.x,last_state.y):
		previous_level=last_state.z;previous_hub=Vector2i(last_state.x,last_state.y)
	last_state=state
	var visible_hubs:Dictionary={}
	if previous_level>=0:visible_hubs[previous_hub]=previous_level
	visible_hubs[hub]=level
	active_road=Vector3i(0,0,-1);sounded=false
	if s[Course.EXIT]>0:
		var gate:=s[Course.EXIT]-1
		var destination:=hub+Vector2i(Course.NEIGHBORS[gate])
		visible_hubs[destination]=level+1
		var start:=hub if gate<4 else destination
		active_road=Vector3i(start.x,start.y,gate%4)
	var visible_links:Dictionary={}
	var shores:=visible_hubs.duplicate()
	pending_roads.clear()
	for tile:Vector2i in visible_hubs:
		if visible_hubs[tile]==Course.LEVELS:continue
		show_terminal(yard,tile,visible_hubs[tile])
		for gate in 8:
			var neighbor:=tile+Vector2i(Course.NEIGHBORS[gate])
			var start:=tile if gate<4 else neighbor
			var key:=Vector3i(start.x,start.y,gate%4)
			visible_links[key]=true
			if tile==hub:ensure_road(yard,key)
			elif not links.has(key) and not pending_roads.has(key):pending_roads.append(key)
			if not visible_hubs.has(neighbor):shores[neighbor]=true
	for key:Vector3i in links.keys():
		if not visible_links.has(key):
			actors.erase(key);links[key].queue_free();links.erase(key)
	for tile:Vector2i in terminals.keys():
		if visible_hubs.get(tile,-1) in [-1,Course.LEVELS]:
			terminals[tile].queue_free();terminals.erase(tile)
	if not shore_fill:
		shore_fill=BoxMesh.new();shore_fill.size=Vector3(72,1,72);shore_fill.material=yard.apron_mat
	for tile:Vector2i in shores:
		if not coasts.has(tile):
			var variant:=posmod(tile.x*5+tile.y*3,8)
			if not shore_meshes.has(variant):shore_meshes[variant]=artist.shoreline(yard,variant)
			var base:=piece(self,shore_meshes[variant]);base.position=Course.center(tile)
			base.rotation.y=Course.ROTATION
			piece(base,shore_fill).position.y=-.53
			coasts[tile]=base
		coasts[tile].get_child(0).visible=visible_hubs.get(tile,-1) in [-1,Course.LEVELS]
	for tile:Vector2i in coasts.keys():
		if not shores.has(tile):coasts[tile].queue_free();coasts.erase(tile)

func animate(yard,time:float,car_position:Vector3)->void:
	# Build the far junction's branches a frame at a time during the approach.
	if not pending_roads.is_empty():ensure_road(yard,pending_roads.pop_back())
	for a:Dictionary in actors.values():
		var phase:float=time*(.11 if a.ferry else .16)+a.phase
		var node:MeshInstance3D=a.node
		node.position=Vector3(a.x,a.y,a.z+sin(phase)*a.amplitude)
		if a.ferry:
			node.position.x+=cos(phase)*4.0
			node.position.y+=sin(time*1.7+a.phase)*.08
			node.rotation.y=atan2(-4.0*sin(phase),a.amplitude*cos(phase))
	if not sounded and actors.has(active_road):
		var actor:Dictionary=actors[active_road]
		var node:=actor.node as MeshInstance3D
		if actor.has("horn") and node.global_position.distance_to(car_position)<52:
			actor.horn.play();sounded=true

func silence()->void:
	for actor:Dictionary in actors.values():
		if actor.has("horn"):actor.horn.stop()
