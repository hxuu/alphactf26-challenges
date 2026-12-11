extends Node3D

const COUPE := preload("res://art/coupe.glb")
const SKY := preload("res://art/quay-sky.jpg")
const TARMAC := preload("res://art/pavement.jpg")
const SURFACES := preload("res://art/dock-surfaces.jpg")
const FACE := preload("res://art/barlow-semibold.ttf")
const MONO := preload("res://art/mono.ttf")
const RouteBook := preload("res://route_book.gd")
const Course := preload("res://course.gd")
const Harbour:=preload("res://harbour.gd")
var harbour:=Harbour.new()
var apron_mat:=StandardMaterial3D.new()
var buildings:=Node3D.new()
var static_parent:Node3D
var daylight:=Environment.new()
var sun:=DirectionalLight3D.new()
var day_progress:=0.0
var target_day:=0.0
var elapsed:=0.0
var sign_hub:=Vector2i(999,999)
var sign_rig:=Node3D.new()
var textures:Dictionary={}
var previous_pos:=Vector3.ZERO
var previous_dir:=Vector3.RIGHT
var render_age:=0.05
var bank:=0.0
var target_bank:=0.0
var water_plane:MeshInstance3D
var current_speed:=0.0
var motor:=AudioStreamPlayer.new()
var car: Node3D
var cam: Camera3D
var arrival_rig:Node3D
var finish_gate:=Node3D.new()
var sign_layout:=Vector3i(-1,-1,-1)
var materials: Dictionary={}
var road_mat: StandardMaterial3D
var cam_dir:=Vector3.RIGHT

var target_pos:=Vector3.ZERO
var target_dir:=Vector3.RIGHT
var car_dir:=Vector3.RIGHT
var snap:=true

static func radial(a:float)->Vector3: return Vector3(sin(a),0,cos(a))
static func tangent(a:float)->Vector3: return Vector3(cos(a),0,-sin(a))

func paint(hex:String)->StandardMaterial3D:
	if materials.has(hex): return materials[hex]
	var m:=StandardMaterial3D.new()
	m.albedo_color=Color(hex)
	m.roughness=.77
	materials[hex]=m
	return m

func metal_texture(color:String, tile:Vector2)->ShaderMaterial:
	var key:=color+str(tile)
	if textures.has(key):return textures[key]
	var shader:=Shader.new()
	shader.code="""shader_type spatial;
uniform sampler2D skin : source_color, repeat_enable, filter_linear_mipmap;
uniform vec4 tint : source_color;
uniform vec2 tile;
varying vec3 local_pos;
varying vec3 nor;
void vertex(){local_pos=VERTEX; nor=NORMAL;}
void fragment(){
vec2 uv=abs(nor.y)>.75?local_pos.xz:vec2(abs(nor.z)>.5?local_pos.x:local_pos.z,-local_pos.y);
vec3 sample_color=texture(skin,(tile+0.008+fract(uv*.21)*.984)*.5).rgb;
ALBEDO=tint.rgb*(.46+1.45*dot(sample_color,vec3(.27,.52,.21))); METALLIC=.26; ROUGHNESS=.73;
}"""
	var m:=ShaderMaterial.new()
	m.shader=shader
	m.set_shader_parameter("skin",SURFACES)
	m.set_shader_parameter("tile",tile)
	m.set_shader_parameter("tint",Color(color))
	textures[key]=m
	return m

func mesh_node(mesh: Mesh, mat:Material, at:Vector3, parent:Node3D)->MeshInstance3D:
	var n:=MeshInstance3D.new()
	n.mesh=mesh
	n.material_override=mat
	(static_parent if parent==self else parent).add_child(n)
	n.position=at
	return n

func box(at:Vector3, dims:Vector3, mat:Material, parent:Node3D=self)->MeshInstance3D:
	var m:=BoxMesh.new()
	m.size=dims
	return mesh_node(m,mat,at,parent)

func beam(a:Vector3,b:Vector3,width:float,mat:Material,parent:Node3D=self)->void:
	var n:=box((a+b)*.5,Vector3(width,width,a.distance_to(b)),mat,parent)
	var dir:=(b-a).normalized()
	n.basis=Basis.looking_at(dir,Vector3.RIGHT if abs(dir.y)>.98 else Vector3.UP)

func text_3d(value:String,at:Vector3,height:float,col:Color,parent:Node3D)->Label3D:
	var label:=Label3D.new()
	label.text=value
	label.font=FACE
	label.font_size=64
	label.pixel_size=height/64
	label.modulate=col
	label.outline_size=0
	label.double_sided=false
	parent.add_child(label)
	label.position=at
	return label

func sign_at(i:int,a:float)->void:
	var rig:=Node3D.new()
	buildings.add_child(rig)
	rig.position=radial(a)*35.5
	rig.basis=Basis.looking_at(-rig.position.normalized(),Vector3.UP,true)
	var lettering:=Node3D.new()
	sign_rig.add_child(lettering);lettering.transform=rig.transform
	# One face looks into the junction; the other two serve cross traffic and
	# arrivals. A driver can never be looking squarely at all three edges.
	var width:=9.6
	var inset:=width/(2.0*tan(PI/3.0))
	var steel:=paint("73817d")
	for shoulder in [-1,1]:
		box(Vector3(6.65*shoulder,2.48,0),Vector3(.22,4.96,.25),steel,rig)
		beam(Vector3(6.65*shoulder,4.05,0),Vector3(5.45*shoulder,4.94,0),.14,steel,rig)
	box(Vector3(0,4.97,0),Vector3(13.52,.22,.24),steel,rig)
	for face in 3:
		var turn:=face*TAU/3
		var side:=Node3D.new();rig.add_child(side);side.rotation.y=turn
		box(Vector3(0,6.35,inset),Vector3(width,2.60,.13),paint("153b39"),side)
		box(Vector3(0,7.55,inset+.08),Vector3(width-.16,.085,.03),paint("e9bd74"),side)
		var front:=radial(turn)*(inset+.10)
		var caption:=text_3d("EXIT %02d"%(i+1),front+Vector3.UP*7.07,.65,Color("#ffd391"),lettering)
		var street:=text_3d("",front+Vector3.UP*5.93,1.36,Color("#fff9e9"),lettering)
		caption.rotation.y=turn;street.rotation.y=turn
		street.set_meta("road",true)

func landscape()->void:
	var env:=daylight;var sky:=Sky.new();var sky_mat:=PanoramaSkyMaterial.new()
	sky_mat.panorama=SKY;sky.sky_material=sky_mat
	env.background_mode=Environment.BG_SKY;env.sky=sky
	env.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color=Color("#a8b8c5")
	env.ambient_light_energy=.54
	env.tonemap_mode=Environment.TONE_MAPPER_ACES
	env.tonemap_exposure=.87
	env.fog_sky_affect=.07
	env.fog_enabled=true;env.fog_light_color=Color("#9badae");env.fog_density=.0026
	var world:=WorldEnvironment.new();world.environment=env;add_child(world)
	sun.light_color=Color("#ffe0b7");sun.light_energy=.68
	sun.shadow_enabled=true;sun.directional_shadow_max_distance=120;add_child(sun);sun.rotation_degrees=Vector3(-22,-50,0)
	var water:=ShaderMaterial.new()
	var waves:=Shader.new()
	waves.code="""shader_type spatial;
	varying vec2 p;
	void vertex(){p=(MODEL_MATRIX*vec4(VERTEX,1.0)).xz;}
	void fragment(){
	float ripples=sin(p.y*1.42+sin(p.x*.38)+TIME*.77)*.5+.5;
	float chop=sin(p.x*.93+p.y*.38-TIME*.52)*.5+.5;
	ALBEDO=mix(vec3(.017,.065,.079),vec3(.085,.22,.23),ripples*chop*.65);
	vec3 bump=vec3(.05*cos(p.x*.93+p.y*.38-TIME*.52),0.,.065*cos(p.y*1.42+sin(p.x*.38)+TIME*.77));
	NORMAL=normalize(NORMAL+(VIEW_MATRIX*vec4(bump,0.)).xyz);
	ROUGHNESS=.32;METALLIC=.17;
	}"""
	water.shader=waves
	water_plane=mesh_node(PlaneMesh.new(),water,Vector3(0,-1,0),self)
	water_plane.reparent(self);water_plane.scale=Vector3(900,1,900)
	apron_mat.albedo_texture=TARMAC;apron_mat.albedo_color=Color("#b0aa97")
	apron_mat.uv1_triplanar=true;apron_mat.uv1_scale=Vector3(.13,.13,.13)
	road_mat=StandardMaterial3D.new();road_mat.albedo_texture=TARMAC;road_mat.albedo_color=Color("#676e71")
	road_mat.roughness=.85;road_mat.cull_mode=BaseMaterial3D.CULL_DISABLED
	for i in 8:
		var a:=(i+.5)*TAU/8
		static_parent=buildings; sign_at(i,a)
		var pole:=radial(a+.20)*35
		beam(pole,pole+Vector3.UP*8,.15,paint("697778"))
		beam(pole+Vector3.UP*8,pole+Vector3.UP*8-radial(a)*2,.12,paint("697778"))
		box(pole+Vector3.UP*7.94-radial(a)*2,Vector3(.84,.18,.48),paint("ffe2ae"))

func engine_audio()->void:
	add_child(motor)
	if DisplayServer.get_name()=="headless":return
	var wav:=AudioStreamWAV.new();wav.format=AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate=22050;wav.loop_mode=AudioStreamWAV.LOOP_FORWARD;wav.loop_end=11025
	var pcm:=PackedByteArray();pcm.resize(22050)
	for i in 11025:
		var phase:=TAU*30*i/11025.0
		var sample:=sin(phase)*.43+sin(phase*2)*.21+sin(phase*3+.15)*.14+sin(phase*5)*.07
		pcm.encode_s16(i*2,roundi(sample*18000))
	wav.data=pcm;motor.stream=wav;motor.volume_db=-26
	visibility_changed.connect(func():
		if visible and not motor.playing:motor.play()
		elif not visible:
			motor.stop()
			harbour.silence())

func merge_geometry(source:Node3D)->ArrayMesh:
	# Combine the static pieces once, then instance the same mesh across the port.
	var surfaces:Dictionary={}
	var mats:Dictionary={}
	for item:Node in source.find_children("*","MeshInstance3D",true,false):
		var part:=item as MeshInstance3D
		var mat:=part.material_override
		var key:=str(mat.get_instance_id())+"/"+part.mesh.get_class()
		if not surfaces.has(key):
			var surface:=SurfaceTool.new();surface.begin(Mesh.PRIMITIVE_TRIANGLES)
			surfaces[key]=surface;mats[key]=mat
		surfaces[key].append_from(part.mesh,0,part.global_transform)
	var combined:=ArrayMesh.new()
	for key in surfaces:
		surfaces[key].set_material(mats[key]);surfaces[key].commit(combined)
	source.free()
	return combined

func _ready()->void:
	add_child(buildings);add_child(sign_rig);add_child(harbour)
	static_parent=buildings
	landscape()
	build_signals()
	var frames:=MeshInstance3D.new()
	frames.mesh=merge_geometry(buildings)
	sign_rig.add_child(frames)
	arrival_rig=sign_rig.duplicate()
	add_child(arrival_rig);arrival_rig.hide()
	add_child(finish_gate);finish_gate.hide()
	for x in [-6.3,6.3]:
		box(Vector3(x,3.4,0),Vector3(.35,6.8,.4),paint("5c6b66"),finish_gate)
	box(Vector3(0,6.1,0),Vector3(13.2,1.4,.4),paint("203d3d"),finish_gate)
	text_3d("FINISH",Vector3(0,6.1,-.23),.92,Color("#f2efdf"),finish_gate).rotation.y=PI
	build_finish_flag()
	for i in 16:
		for j in 2:
			box(Vector3((i-7.5)*.70,.063,(j-.5)*.7),Vector3(.70,.018,.70),paint("e9e9d8" if (i+j)%2==0 else "384348"),finish_gate)
	static_parent=null
	engine_audio()
	car=Node3D.new();add_child(car)
	var model:Node3D=COUPE.instantiate()
	car.add_child(model);model.rotation.y=PI/2
	cam=Camera3D.new();cam.fov=61;cam.near=.12;cam.far=470;add_child(cam)
	cam.current=true

func build_finish_flag()->void:
	# Mount the flag outboard of the shoulder and above the gantry lettering.
	beam(Vector3(6.3,6.7,0),Vector3(6.3,9.35,0),.10,paint("a9a595"),finish_gate)
	var cap:=SphereMesh.new()
	cap.radius=.11;cap.height=.22
	mesh_node(cap,paint("d7a860"),Vector3(6.3,9.35,0),finish_gate)
	var fabric:=PlaneMesh.new()
	fabric.orientation=PlaneMesh.FACE_Z
	fabric.size=Vector2(3.3,1.88)
	fabric.subdivide_width=19;fabric.subdivide_depth=7
	var shader:=Shader.new()
	shader.code="""shader_type spatial;
	render_mode cull_disabled;
	uniform vec4 ivory : source_color;
	uniform vec4 ink : source_color;
	uniform vec4 fly : source_color;
	varying vec2 cloth;
	void vertex(){
		cloth = vec2(VERTEX.x/3.3 + 0.5, VERTEX.y/1.88 + 0.5);
		float u = cloth.x;
		float phase = 8.0*u - 2.7*TIME + 0.8*cloth.y;
		float wave = 0.25*sin(phase) + 0.14*sin(phase*0.5);
		VERTEX.z += u*wave;
		VERTEX.y += u*(0.10*sin(phase*0.5) - 0.22);
		float slope = (wave + u*(2.0*cos(phase) + 0.56*cos(phase*0.5)))/3.3;
		NORMAL = normalize(vec3(-slope, 0.0, 1.0));
	}
	void fragment(){
		float checks = mod(floor(cloth.x*7.0) + floor(cloth.y*4.0), 2.0);
		vec3 fabric = mix(ink.rgb, ivory.rgb, checks);
		fabric = mix(fabric, ivory.rgb, 1.0-smoothstep(0.016,0.025,cloth.x));
		fabric = mix(fabric, fly.rgb, smoothstep(0.965,0.975,cloth.x));
		ALBEDO = fabric; ROUGHNESS = 0.91;
	}"""
	var material:=ShaderMaterial.new()
	material.shader=shader
	material.set_shader_parameter("ivory",Color("#f2e7c8"))
	material.set_shader_parameter("ink",Color("#163639"))
	material.set_shader_parameter("fly",Color("#c34e32"))
	mesh_node(fabric,material,Vector3(7.95,8.20,-.02),finish_gate)

func build_signals()->void:
	var signals:=Node3D.new()
	signals.name="Signals"
	sign_rig.add_child(signals)
	var amber:=StandardMaterial3D.new()
	amber.albedo_color=Color("#ffb531")
	amber.emission_enabled=true
	amber.emission=Color("#ff971b")
	amber.emission_energy_multiplier=2.2
	for gate in 8:
		var mast:=Node3D.new()
		signals.add_child(mast)
		box(Vector3(0,1.4,0),Vector3(.24,2.8,.24),paint("36444a"),mast)
		box(Vector3(0,2.15,0),Vector3(.27,.3,.27),paint("edc47a"),mast)
		box(Vector3(0,2.95,0),Vector3(.76,.20,.76),paint("243238"),mast)
		box(Vector3(0,3.28,0),Vector3(.57,.48,.57),amber,mast)
		box(Vector3(0,3.57,0),Vector3(.76,.12,.76),paint("243238"),mast)

func signal_position(gate:int)->Vector3:
	var mast:Node3D=sign_rig.get_node("Signals").get_child(gate)
	return mast.global_position

func name_junctions(level:int,recorder:RouteBook,state:=PackedInt32Array())->void:
	if state.is_empty():state=recorder.readout()
	var entry:=Course.entry_of(state)
	var next_entry:=(state[Course.EXIT]+3)%8 if state[Course.EXIT] else -1
	var layout:=Vector3i(level,entry,next_entry)
	if layout==sign_layout:return
	sign_layout=layout
	for rig:Node3D in [sign_rig,arrival_rig]:
		var next:=level+int(rig==arrival_rig)
		var signals:=rig.get_node("Signals") as Node3D
		signals.visible=next<Course.LEVELS
		for i in 8:
			var road:=recorder.exit_name(next,i,next_entry if rig==arrival_rig else entry) if next<Course.LEVELS else "Ferry terminal"
			for label:Label3D in rig.get_child(i).get_children():
				if label.has_meta("road"):label.text=road
			if signals.visible:
				var offset:=Vector2(recorder.beacon_offset(next,i))*.01
				signals.get_child(i).position=Course.grid_to_world(offset.x,offset.y)

func reset_trip()->void:
	sign_layout=Vector3i(-1,-1,-1)
	harbour.reset()
	day_progress=0.0;target_day=0.0;elapsed=0.0

func update_daylight(dt:float)->void:
	day_progress=move_toward(day_progress,target_day,dt*.12)
	var warm:=smoothstep(.18,1.0,day_progress)
	sun.light_color=Color("#fff0d9").lerp(Color("#ffc592"),warm)
	sun.light_energy=lerpf(.78,.62,warm)
	sun.rotation_degrees=Vector3(lerpf(-39,-15,day_progress),-54+day_progress*35,0)
	daylight.fog_light_color=Color("#acc4cd").lerp(Color("#cfaf9a"),warm)
	daylight.ambient_light_color=Color("#aabac6").lerp(Color("#a6a9c0"),warm)
	daylight.fog_density=lerpf(.0025,.0034,warm)

func pose(s:PackedInt32Array)->void:
	current_speed=s[Course.SPEED]
	motor.pitch_scale=.75+absf(current_speed)*.014
	previous_pos=target_pos;previous_dir=target_dir
	target_pos=Course.position_of(s)+Vector3.UP*.075
	var bearing:=s[Course.YAW]*TAU/16384+Course.ROTATION
	target_dir=radial(bearing)
	if s[Course.HEIGHT]>0 and not snap:
		var travel:=Vector2(target_pos.x-previous_pos.x,target_pos.z-previous_pos.z).length()
		if travel>.015:
			target_dir.y=(target_pos.y-previous_pos.y)/travel*signi(current_speed)
			target_dir=target_dir.normalized()
		else:target_dir=previous_dir
	if s[Course.EXIT]>0:
		var next:=Course.point(s)+Vector2(sin(bearing-Course.ROTATION),cos(bearing-Course.ROTATION))
		var gate:=s[Course.EXIT]-1
		var road:=Course.link(Course.hub_of(s),gate)
		var along:=(next-Vector2(Course.hub_of(s))*Course.SPACING).dot(road.axis)
		target_dir.y=road.elevation(along)-(target_pos.y-.075)
		target_dir=target_dir.normalized()
	target_bank=-s[Course.STEER]*.000040*clampf(current_speed/75.0,-.4,1)
	render_age=0
	var hub:=Course.hub_of(s)
	target_day=clampf(float(s[Course.LEVEL])/(Course.LEVELS-1),0,1)
	harbour.sync(self,s)
	water_plane.position=Course.center(hub)+Vector3.DOWN
	if sign_hub!=hub:
		sign_hub=hub;sign_rig.position=Course.center(hub)
	var final_approach:=s[Course.LEVEL]==Course.LEVELS-1 and s[Course.EXIT]>0
	finish_gate.visible=final_approach or s[Course.LEVEL]==Course.LEVELS
	if finish_gate.visible:
		var gate:=s[Course.EXIT]-1 if final_approach else s[Course.LAST_EXIT]
		var direction:=Vector2i(Course.NEIGHBORS[gate])
		var berth:=hub+direction if final_approach else hub
		finish_gate.rotation.y=Course.ROTATION+gate*PI/4
		finish_gate.position=Course.center(berth)-radial(finish_gate.rotation.y)*33.8
	sign_rig.visible=s[Course.LEVEL]<Course.LEVELS
	arrival_rig.visible=s[Course.EXIT]>0 and not final_approach
	if arrival_rig.visible:
		arrival_rig.position=Course.center(hub+Vector2i(Course.NEIGHBORS[s[Course.EXIT]-1]))

func _process(dt:float)->void:
	if not visible:return
	elapsed+=dt
	harbour.animate(self,elapsed,target_pos)
	update_daylight(dt)
	render_age=minf(render_age+dt,.05)
	if snap:
		previous_pos=target_pos;previous_dir=target_dir;cam_dir=target_dir;snap=false
	car.position=previous_pos.lerp(target_pos,render_age*20)
	car_dir=previous_dir.slerp(target_dir,render_age*20).normalized()
	bank=lerpf(bank,target_bank,1-exp(-9*dt))
	car.basis=Basis.looking_at(car_dir,Vector3.UP).rotated(car_dir,bank)
	cam_dir=cam_dir.slerp(car_dir,1-exp(-7.5*dt)).normalized()
	var pace:=clampf(absf(current_speed)/100,0,1)
	cam.fov=lerpf(cam.fov,60+pace*6,1-exp(-4*dt))
	cam.position=car.position-cam_dir*(6.6+pace*1.1)+Vector3.UP*3.05
	cam.look_at(car.position+cam_dir*7.0+Vector3.UP*1.12)
