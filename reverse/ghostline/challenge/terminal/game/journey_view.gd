extends RefCounted

const Course:=preload("res://course.gd")
const WIDTH:=5.65
var ground_materials:Dictionary={}
var pines:Array[ArrayMesh]=[]
var needles:=StandardMaterial3D.new()

func ground(yard,theme:int)->Material:
	if ground_materials.has(theme):return ground_materials[theme]
	var shader:=Shader.new()
	shader.code="""shader_type spatial;
	uniform sampler2D grain : source_color, repeat_enable, filter_linear_mipmap;
	uniform vec4 tint : source_color;
	varying vec3 pos;
	void vertex(){pos=(MODEL_MATRIX*vec4(VERTEX,1.)).xyz;}
	void fragment(){
		vec2 uv=pos.xz+vec2(pos.y*.63,pos.y*.41);
		float coarse=texture(grain,uv*.058).g;
		float grit=texture(grain,uv*.63).r;
		float band=sin(pos.x*.17+cos(pos.z*.13)*2.)*.5+.5;
		ALBEDO=tint.rgb*(.42+.72*coarse+.44*grit+.10*band);
		ROUGHNESS=.97;
	}"""
	var mat:=ShaderMaterial.new();mat.shader=shader
	var colors:=["8c866b","8b897c","737b55","898578","868371","918572","908567","93948a"]
	mat.set_shader_parameter("grain",yard.TARMAC)
	mat.set_shader_parameter("tint",Color(colors[theme]))
	ground_materials[theme]=mat
	return mat

func cylinder(yard,root:Node3D,at:Vector3,bottom:float,top:float,height:float,color:String,sides:=16)->MeshInstance3D:
	var mesh:=CylinderMesh.new()
	mesh.radial_segments=sides;mesh.rings=1
	mesh.bottom_radius=bottom;mesh.top_radius=top;mesh.height=height
	return yard.mesh_node(mesh,yard.paint(color),at,root)

func slab(yard,root:Node3D,a:Vector3,b:Vector3,width:float,height:float,material:Material)->MeshInstance3D:
	var deck:MeshInstance3D=yard.box((a+b)*.5,Vector3(width,height,a.distance_to(b)+.08),material,root)
	deck.basis=Basis.looking_at(b-a,Vector3.UP)
	return deck

func vertex(surface:SurfaceTool,at:Vector3,normal:Vector3)->void:
	surface.set_normal(normal);surface.set_uv(Vector2(at.x,at.z)*.2);surface.add_vertex(at)

func strip(surface:SurfaceTool,a:Vector3,b:Vector3,c:Vector3,d:Vector3)->void:
	var normal:=(b-a).cross(c-a).normalized()
	for point in [a,c,b,a,d,c]:vertex(surface,point,normal)

func surface_point(road:Course.Link,z:float,x:=0.0)->Vector3:
	return Vector3(road.offset(z)+x,road.elevation(z)+.055,z)

func roadside(road:Course.Link,z:float,dir:int)->float:
	if road.theme in [1,7]:return 6.0
	var wide:=17.0
	if road.theme==0:wide=27 if dir<0 else 10
	elif road.theme==2:wide=28
	elif road.theme==4:wide=48 if dir>0 else 15
	elif road.theme==5 or road.theme==6:wide=27
	return wide+3.2*sin(z*.083+dir*1.7+road.profile)+2.0*cos(z*.16+dir)

func build(yard,road:Course.Link)->ArrayMesh:
	var root:=Node3D.new()
	yard.add_child(root)
	var asphalt:=SurfaceTool.new();asphalt.begin(Mesh.PRIMITIVE_TRIANGLES)
	var banks:=SurfaceTool.new();banks.begin(Mesh.PRIMITIVE_TRIANGLES)
	var stripe:Material=yard.paint("e6d9b8")
	var steel:Material=yard.paint("68777a")
	var breakpoints:=PackedFloat32Array([32.0])
	for i in range(road.knots.size()-1):
		var lo:=road.knots[i].y;var hi:=road.knots[i+1].y
		var steps:=ceili((hi-lo)/4)
		for j in range(1,steps+1):breakpoints.append(lerpf(lo,hi,float(j)/steps))
	for i in range(breakpoints.size()-1):
		var lo:=breakpoints[i];var hi:=breakpoints[i+1]
		var a:=surface_point(road,lo);var b:=surface_point(road,hi)
		strip(asphalt,a-Vector3.RIGHT*WIDTH,b-Vector3.RIGHT*WIDTH,b+Vector3.RIGHT*WIDTH,a+Vector3.RIGHT*WIDTH)
		for dir:int in [-1,1]:
			var near_a:=a+Vector3.RIGHT*(WIDTH*dir)
			var near_b:=b+Vector3.RIGHT*(WIDTH*dir)
			var far_a:=a+Vector3(roadside(road,lo,dir)*dir,-.28,0)
			var far_b:=b+Vector3(roadside(road,hi,dir)*dir,-.28,0)
			var beach:=5.5 if road.theme in [0,2] else 1.8
			var toe_a:=far_a+Vector3(dir*beach,-far_a.y-1.8,0)
			var toe_b:=far_b+Vector3(dir*beach,-far_b.y-1.8,0)
			# Leave a clear opening above the lower diagonal road.
			var crossing:=road.gate%4==1 and absf((lo+hi)*.5-road.length*.5)<12
			if not crossing:
				if dir>0:
					strip(banks,near_a-Vector3.UP*.05,near_b-Vector3.UP*.05,far_b,far_a)
					strip(banks,far_a,far_b,toe_b,toe_a)
				else:
					strip(banks,far_a,far_b,near_b-Vector3.UP*.05,near_a-Vector3.UP*.05)
					strip(banks,toe_a,toe_b,far_b,far_a)
			var offset:=Vector3(5.32*dir,.027,0)
			yard.beam(a+offset,b+offset,.095,stripe,root)
			if road.theme in [1,7] or crossing or a.y>1.5:
				var edge:=Vector3(5.72*dir,.68,0)
				yard.beam(a+edge,b+edge,.16,steel,root)
				if i%2==0:yard.beam(a+edge-Vector3.UP*.7,a+edge,.13,steel,root)
		if road.gate%4==1 and absf((lo+hi)*.5-road.length*.5)<17 or road.theme in [1,7]:
			# Use the same cross sections as the curved asphalt, including at the seams.
			strip(banks,a+Vector3(-WIDTH,-.05,0),a+Vector3(-WIDTH,-.46,0),b+Vector3(-WIDTH,-.46,0),b+Vector3(-WIDTH,-.05,0))
			strip(banks,b+Vector3(WIDTH,-.05,0),b+Vector3(WIDTH,-.46,0),a+Vector3(WIDTH,-.46,0),a+Vector3(WIDTH,-.05,0))
		if i%2==0:yard.beam(a+Vector3.UP*.03,b+Vector3.UP*.03,.12,stripe,root)
	yard.mesh_node(asphalt.commit(),yard.road_mat,Vector3.ZERO,root)
	yard.mesh_node(banks.commit(),ground(yard,road.theme),Vector3.ZERO,root)
	for z in [39.5,road.length-39.5]:
		for mark in [-4,-2,0,2,4]:
			var at:=surface_point(road,z,float(mark))+Vector3.UP*.033
			yard.beam(at-Vector3.RIGHT*.52,at+Vector3.RIGHT*.52,.15,stripe,root)
	var rng:=RandomNumberGenerator.new();rng.seed=7649+road.profile*13+road.gate%4
	var station:=road.length*(.29 if road.gate%2 else .50)
	bend_signs(yard,root,road)
	match road.theme:
		0:lighthouse(yard,root,road,station,rng)
		1:truss(yard,root,road,station)
		2:forest(yard,root,road,rng)
		3:gallery(yard,root,road,station)
		4:railway(yard,root,road)
		5:container_quay(yard,root,road,station,rng)
		6:silos(yard,root,road,station)
		7:ferry_landing(yard,root,road,station)
	return yard.merge_geometry(root)

func bend_signs(yard,root:Node3D,road:Course.Link)->void:
	# Place approach-facing chevrons on the outside of the strongest bend in each half.
	for direction:int in [1,-1]:
		var best:=0.0;var apex:=0.0;var turn:=0
		for i in range(2,road.knots.size()-2):
			var p:=road.knots[i]
			if (p.y<road.length*.5)!=(direction==1):continue
			var incoming:=(p-road.knots[i-1]).normalized()
			var outgoing:=(road.knots[i+1]-p).normalized()
			var bend:=outgoing.x-incoming.x
			if absf(bend)>best:
				best=absf(bend);turn=int(signf(bend));apex=p.y
		if best<.18:continue
		var anchor:=surface_point(road,apex,-turn*7.1)
		var back:=Node3D.new();root.add_child(back);back.position=anchor
		back.rotation.y=PI if direction==1 else 0.0
		yard.box(Vector3.UP*.83,Vector3(.13,1.65,.13),yard.paint("707a78"),back)
		yard.box(Vector3.UP*1.89,Vector3(1.55,.81,.12),yard.paint("2b3838"),back)
		var right:=-turn*direction
		for x in [-.36,.28]:
			var tip:=Vector3(x+right*.17,1.89,.078)
			yard.beam(Vector3(x-right*.10,2.16,.078),tip,.12,yard.paint("f2ce7a"),back)
			yard.beam(Vector3(x-right*.10,1.62,.078),tip,.12,yard.paint("f2ce7a"),back)

func lighthouse(yard,root:Node3D,road:Course.Link,z:float,rng:RandomNumberGenerator)->void:
	var pos:=surface_point(road,z,-19)
	var rig:=Node3D.new();root.add_child(rig);rig.position=pos
	cylinder(yard,rig,Vector3.UP*.75,4.8,4.3,1.5,"686757")
	for i in 5:
		cylinder(yard,rig,Vector3.UP*(3.0+i*3.1),3.0-i*.22,2.78-i*.22,3.12,"ece3c8" if i%2==0 else "a84432")
	cylinder(yard,rig,Vector3.UP*17.15,2.85,2.85,.45,"303c40")
	cylinder(yard,rig,Vector3.UP*18.65,1.9,1.9,2.5,"eed396",10)
	for i in 8:
		var angle:=i*TAU/8
		var foot:=Vector3(sin(angle)*1.9,17.3,cos(angle)*1.9)
		yard.beam(foot,foot+Vector3.UP*2.6,.16,yard.paint("394544"),rig)
	cylinder(yard,rig,Vector3.UP*20.55,2.8,.15,1.5,"873e30")
	yard.box(Vector3(-.15,2.0,2.8),Vector3(1.3,2.5,.2),yard.paint("304749"),rig)
	for i in 19:
		var at:=rng.randf_range(55,road.length-55)
		if road.gate%2 and absf(at-road.length*.5)<18:continue
		var rock:=surface_point(road,at,-roadside(road,at,-1)-rng.randf_range(0,4))
		rock.y=-.65
		var r:=rng.randf_range(1.2,3.7)
		var stone:=cylinder(yard,root,rock,r,r*.57,r*.7,"76786b",6)
		stone.rotation.y=rng.randf_range(0,PI)

func truss(yard,root:Node3D,road:Course.Link,z:float)->void:
	var steel:Material=yard.paint("95513c");var dark:Material=yard.paint("514841")
	var spans:=7;var step:=5.0
	for i in spans+1:
		var at:=z+(i-spans*.5)*step
		var c:=surface_point(road,at)
		yard.beam(c+Vector3(-6.25,8,0),c+Vector3(6.25,8,0),.44,steel,root)
		for dir:int in [-1,1]:
			var foot:=c+Vector3.RIGHT*6.25*dir
			yard.beam(foot,foot+Vector3.UP*8,.50,steel,root)
			if i==spans:continue
			var end:=surface_point(road,at+step,6.25*dir)
			yard.beam(foot+Vector3.UP*8,end+Vector3.UP*8,.54,steel,root)
			yard.beam(foot+Vector3.UP*1.05,end+Vector3.UP*1.05,.33,dark,root)
			yard.beam(foot+Vector3.UP*(1.1 if i%2==0 else 7.85),end+Vector3.UP*(7.85 if i%2==0 else 1.1),.34,steel,root)
		if i in [0,spans]:
			for dir:int in [-1,1]:
				var support:=c+Vector3.RIGHT*6.25*dir
				yard.box(Vector3(support.x,(support.y-2)*.5,support.z),Vector3(2.2,support.y+2,2.6),yard.paint("85877e"),root)

func forest(yard,root:Node3D,road:Course.Link,rng:RandomNumberGenerator)->void:
	if pines.is_empty():
		needles.vertex_color_use_as_albedo=true;needles.cull_mode=BaseMaterial3D.CULL_DISABLED
		needles.roughness=.97
		for seed_id in 3:pines.append(pine_mesh(seed_id))
	for i in 70:
		var z:=rng.randf_range(49,road.length-49)
		if road.gate%2 and absf(z-road.length*.5)<22:continue
		var side:=1 if i%2 else -1
		var p:=surface_point(road,z,side*rng.randf_range(10,roadside(road,z,side)-2))-Vector3.UP*.30
		var h:=rng.randf_range(4.8,11.3)
		cylinder(yard,root,p+Vector3.UP*h*.20,.28,.22,h*.45,"665347",7)
		var crown:MeshInstance3D=yard.mesh_node(pines[i%3],needles,p,root)
		crown.scale=Vector3.ONE*h;crown.rotation.y=rng.randf_range(0,TAU)

func pine_mesh(seed_id:int)->ArrayMesh:
	var rng:=RandomNumberGenerator.new();rng.seed=935+seed_id*127
	var st:=SurfaceTool.new();st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for tier in 9:
		var y:=.25+tier*.085
		var radius:=.27*pow(1.0-tier/10.0,.76)
		for j in 9:
			var angle:=(j+.39*tier+rng.randf_range(-.18,.18))*TAU/9
			var axis:=Vector3(sin(angle),0,cos(angle))
			var side:=Vector3(axis.z,0,-axis.x)
			var extent:=radius*rng.randf_range(.84,1.18)
			var stem:=Vector3.UP*(y+.09)
			var ridge:=Vector3.UP*(y+.032)+axis*extent*.49
			var left:=Vector3.UP*(y-.036)+axis*extent*.56-side*extent*.32
			var right:=left+side*extent*.64
			var tip:=axis*extent+Vector3.UP*(y-.025+rng.randf_range(-.034,.01))
			var shade:=Color("#243f36").lerp(Color("#546c51"),rng.randf_range(.05,.85))
			for v:Vector3 in [stem,left,ridge,stem,ridge,right,left,tip,ridge,ridge,tip,right]:
				st.set_normal((Vector3.UP*.85+axis*.28).normalized())
				st.set_color(shade.lightened(.045) if v==tip else shade)
				st.add_vertex(v)
	return st.commit()

func gallery(yard,root:Node3D,road:Course.Link,z:float)->void:
	var shell:Material=yard.paint("7a8280");var lining:Material=yard.paint("424e52")
	for i in 8:
		var start:=z-16+i*4.0
		var a:=surface_point(road,start);var b:=surface_point(road,start+4)
		# Build each roof from the two actual cross sections so bends stay open.
		var roof:=SurfaceTool.new();roof.begin(Mesh.PRIMITIVE_TRIANGLES)
		strip(roof,a+Vector3(-7,6.5,0),b+Vector3(-7,6.5,0),b+Vector3(7,6.5,0),a+Vector3(7,6.5,0))
		strip(roof,a+Vector3(7,6,0),b+Vector3(7,6,0),b+Vector3(-7,6,0),a+Vector3(-7,6,0))
		yard.mesh_node(roof.commit(),shell,Vector3.ZERO,root)
		for side:int in [-1,1]:
			var foot:=a+Vector3.RIGHT*6.8*side
			yard.beam(foot,foot+Vector3.UP*6.5,.64,shell,root)
			if side<0:slab(yard,root,foot+Vector3.UP*3,b+Vector3(6.8*side,3,0),.55,6,lining)
			if i%2==0:
				yard.beam(foot+Vector3(-.5*side,5.75,0),foot+Vector3(-1.8*side,5.75,0),.22,yard.paint("ffe2a0"),root)
		if i in [0,7]:
			var end:=a if i==0 else b
			yard.beam(end+Vector3(-7.1,6.25,0),end+Vector3(7.1,6.25,0),.67,shell,root)

func track_span(road:Course.Link)->Vector2:
	return Vector2(53,road.length*.5-16 if road.gate%2 else road.length-53)

func vehicle_lane(road:Course.Link)->float:
	var span:=track_span(road)
	var left:=0.0;var right:=0.0
	for p in road.knots:
		if p.y<span.x or p.y>span.y:continue
		left=minf(left,p.x);right=maxf(right,p.x)
	# Keep the track alongside the inner bank and the ferry in open water.
	if road.theme==7:return left-17
	return left-11 if absf(left)<absf(right) else right+11

func railway(yard,root:Node3D,road:Course.Link)->void:
	var span:=track_span(road)
	var lane:=vehicle_lane(road)
	var below:Material=yard.paint("635c4e")
	yard.box(Vector3(lane,-.52,(span.x+span.y)*.5),Vector3(6,1.36,span.y-span.x+4),below,root)
	for z in range(int(span.x),int(span.y)+1,2):
		yard.box(Vector3(lane,.19,z),Vector3(3.0,.15,.28),below,root)
	for x in [lane-.85,lane+.85]:
		yard.box(Vector3(x,.28,(span.x+span.y)*.5),Vector3(.12,.16,span.y-span.x),yard.paint("a1a39b"),root)
	for z in [span.x+2,span.y-2]:
		var mast:=lane+signf(lane)*2.7
		yard.box(Vector3(mast,2.6,z),Vector3(.23,5.2,.23),yard.paint("526362"),root)
		yard.box(Vector3(mast,5.0,z),Vector3(.64,1.4,.45),yard.paint("2f3e40"),root)
		for face:int in [-1,1]:
			yard.box(Vector3(mast,5.3,z+face*.25),Vector3(.28,.29,.10),yard.paint("efbf72"),root)

func container_quay(yard,root:Node3D,road:Course.Link,z:float,rng:RandomNumberGenerator)->void:
	var gantry:Material=yard.paint("35817d");var trim:Material=yard.paint("e1b063")
	for at in [z-4,z+4]:
		var c:=surface_point(road,at)
		for dir:int in [-1,1]:
			var foot:=c+Vector3.RIGHT*9*dir
			yard.box(foot+Vector3.UP*.6,Vector3(1.8,1.2,3),yard.paint("434d4e"),root)
			yard.beam(foot+Vector3.UP,foot+Vector3.UP*13,1.0,gantry,root)
		yard.beam(c+Vector3(-10,13,0),c+Vector3(11,13,0),1.45,gantry,root)
	yard.box(surface_point(road,z,-8)+Vector3.UP*11.8,Vector3(3.1,2.5,3.6),trim,root)
	for i in 14:
		var at:=rng.randf_range(55,road.length-55)
		if absf(at-z)<9 or (road.gate%2 and absf(at-road.length*.5)<22):continue
		var pos:=surface_point(road,at,(-1 if i%2 else 1)*rng.randf_range(13,20))
		for layer in 1+i%3:
			var siding:Material=yard.metal_texture(["965b45","527977","aa8756"][(i+layer)%3],Vector2.ZERO)
			yard.box(pos+Vector3.UP*(1.3+layer*2.6),Vector3(2.5,2.55,6.2),siding,root)

func silos(yard,root:Node3D,road:Course.Link,z:float)->void:
	var bridge:Material=yard.paint("636e6f")
	for i in 5:
		var at:=z+(i-2)*6.6
		var p:=surface_point(road,at,14+(i%2)*4)
		var h:=15.0+(i%3)*2
		cylinder(yard,root,p+Vector3.UP*h*.5,3.2,3.2,h,"b3b3a6",22)
		cylinder(yard,root,p+Vector3.UP*(h+1.0),3.45,.35,2,"838d89",22)
		for stripe in [2.0,h*.63,h-.5]:cylinder(yard,root,p+Vector3.UP*stripe,3.24,3.24,.14,"8c9690",22)
		for x in [-.36,.36]:
			yard.beam(p+Vector3(-3.24,.7,x),p+Vector3(-3.24,h+.2,x),.10,bridge,root)
		for rung in range(1,int(h*2)):
			yard.beam(p+Vector3(-3.24,rung*.5,-.36),p+Vector3(-3.24,rung*.5,.36),.065,bridge,root)
	yard.beam(surface_point(road,z,-9),surface_point(road,z,-9)+Vector3.UP*7,.65,bridge,root)
	yard.beam(surface_point(road,z,-9)+Vector3.UP*7,surface_point(road,z,15)+Vector3.UP*16.5,1.4,bridge,root)

func ferry_landing(yard,root:Node3D,road:Course.Link,z:float)->void:
	for side:int in [-1,1]:
		var p:=surface_point(road,z,side*9.0)
		yard.box(p-Vector3.UP*.35,Vector3(5,.7,14),yard.paint("787365"),root)
		for j in [-5,5]:
			cylinder(yard,root,p+Vector3(side*2,.1,j),.35,.32,2.2,"6d6054",8)
	var hut:=surface_point(road,z,-9)+Vector3.UP*1.45
	yard.box(hut,Vector3(3.4,2.9,4.0),yard.paint("c8c2a7"),root)
	yard.box(hut+Vector3.UP*.42,Vector3(3.48,.8,4.08),yard.paint("496770"),root)
	yard.box(hut+Vector3.UP*1.52,Vector3(4.1,.16,4.7),yard.paint("587371"),root)
	for side:int in [-1,1]:
		var post:=surface_point(road,z+side*13,-6.8)
		yard.box(post+Vector3.UP*2.5,Vector3(.18,5,.18),yard.paint("516368"),root)
		yard.beam(post+Vector3.UP*4.9,post+Vector3(-1.25,4.9,0),.15,yard.paint("516368"),root)
		yard.box(post+Vector3(-1.23,4.8,0),Vector3(.67,.2,.45),yard.paint("eac68a"),root)

func build_vehicle(yard,theme:int)->ArrayMesh:
	var root:=Node3D.new();yard.add_child(root)
	if theme==4:
		for z in [-7.1,0.0,7.3]:
			yard.box(Vector3(0,.89,z),Vector3(2.45,.48,6.8),yard.paint("394245"),root)
			for bogie in [-2.1,2.1]:
				yard.box(Vector3(0,.56,z+bogie),Vector3(2.22,.47,1.2),yard.paint("293337"),root)
			if z<0:
				yard.box(Vector3(0,1.92,z),Vector3(2.35,1.6,5.9),yard.paint("ac5c3e"),root)
				yard.box(Vector3(0,2.85,z+1.45),Vector3(2.5,1.3,2.4),yard.paint("d8b373"),root)
				yard.box(Vector3(0,3.08,z+1.45),Vector3(2.57,.62,2.44),yard.paint("394e56"),root)
			else:
				var tank:=cylinder(yard,root,Vector3(0,2.03,z),1.14,1.14,5.9,"a0aca5",16)
				tank.rotation.x=PI*.5
	else:
		var hull:=CylinderMesh.new();hull.radial_segments=8;hull.rings=1
		hull.bottom_radius=.74;hull.top_radius=1;hull.height=1.8
		var ship:MeshInstance3D=yard.mesh_node(hull,yard.paint("334c57"),Vector3(0,.32,0),root)
		ship.scale=Vector3(2.75,1,8.4)
		yard.box(Vector3(0,1.6,-.3),Vector3(4.25,1.1,10.5),yard.paint("d9d7c1"),root)
		yard.box(Vector3(0,2.5,-1.6),Vector3(3.35,1.25,6.4),yard.paint("d1cdb2"),root)
		yard.box(Vector3(0,2.68,-1.6),Vector3(3.42,.54,6.48),yard.paint("3d5e6b"),root)
		yard.box(Vector3(0,3.22,-1.6),Vector3(3.8,.17,6.8),yard.paint("a04f38"),root)
		cylinder(yard,root,Vector3(0,3.0,2.8),.56,.54,2.2,"aa603e",12)
	return yard.merge_geometry(root)

func build_apron(yard,level:int)->ArrayMesh:
	var root:=Node3D.new();yard.add_child(root)
	var grid:=Node3D.new();root.add_child(grid);grid.rotation.y=Course.ROTATION
	# The structure sits between two exits on the apron rather than across a road.
	var corner:=Node3D.new();grid.add_child(corner)
	var angle:=(level%8+.5)*PI/4
	corner.position=Vector3(sin(angle),0,cos(angle))*43.5;corner.rotation.y=angle
	var district:=level/2
	if district in [1,3,6]:
		var tall:=5.4 if district==3 else 3.25
		yard.box(Vector3.UP*tall*.5,Vector3(6.7,tall,4.4),yard.metal_texture("abac9c",Vector2(1,0)),corner)
		yard.box(Vector3.UP*tall*.72,Vector3(6.78,tall*.22,4.48),yard.paint("41575b"),corner)
		yard.box(Vector3.UP*(tall+.13),Vector3(7.4,.25,5.2),yard.paint("616e69"),corner)
	elif district in [2,4]:
		for x in [-2.0,2.0]:
			cylinder(yard,corner,Vector3(x,3,0),1.9,1.9,6,"aeb2a3",16)
			cylinder(yard,corner,Vector3(x,6.55,0),2.04,.2,1.1,"808b84",16)
	else:
		yard.box(Vector3.UP*1.6,Vector3(6,3.2,4.0),yard.paint("c1b8a1"),corner)
		yard.box(Vector3.UP*2.23,Vector3(6.1,.83,4.1),yard.paint("49616a"),corner)
		yard.box(Vector3.UP*3.32,Vector3(6.9,.22,4.8),yard.paint("965a42" if district==0 else "687a75"),corner)
	return yard.merge_geometry(root)

func shoreline(yard,variant:int)->ArrayMesh:
	# The island stays in place when an unvisited terminal opens for the drive.
	# Its square interior matches the floor in JunctionView, including dock cutouts.
	var surface:=SurfaceTool.new();surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var inner:=PackedVector3Array();var outer:=PackedVector3Array();var beach:=PackedVector3Array()
	for i in 49:
		var angle:=(i%48)*TAU/48.0
		var dir:=Vector3(sin(angle),0,cos(angle))
		var edge:=36.0/maxf(absf(dir.x),absf(dir.z))
		var inlet:=4.4*sin(angle*3+variant*.93)+3.7*cos(angle*2-variant*.8)
		inner.append(dir*edge+Vector3.DOWN*.025)
		outer.append(dir*(edge+13.0+inlet)+Vector3.DOWN*.13)
		beach.append(dir*(edge+16.5+inlet)+Vector3.DOWN*1.8)
	for i in 48:
		strip(surface,inner[i],outer[i],outer[i+1],inner[i+1])
		strip(surface,outer[i],beach[i],beach[i+1],outer[i+1])
	var mesh:=surface.commit()
	mesh.surface_set_material(0,ground(yard,variant))
	return mesh
