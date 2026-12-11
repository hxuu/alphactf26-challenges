extends RefCounted

# Meshes are built once per visited plan in grid coordinates. Yard instances the
# same mesh on the approaches, so the destination is visible before arrival.
const Course:=preload("res://course.gd")
const INNER:=36.0
const HALF_ROAD:=4.65

func build(yard,level:int)->ArrayMesh:
	var plan:=Course.layout(level)
	var source:=Node3D.new()
	yard.add_child(source)
	var grid:=Node3D.new()
	source.add_child(grid)
	grid.rotation.y=Course.ROTATION
	make_ground(yard,grid,plan.props)
	make_streets(yard,grid,plan)
	for prop:Dictionary in plan.props:
		make_landmark(yard,grid,prop)
	return yard.merge_geometry(source)

func make_ground(yard,grid:Node3D,props:Array)->void:
	var slabs:Array[Rect2]=[Rect2(-INNER,-INNER,INNER*2,INNER*2)]
	for prop:Dictionary in props:
		if prop.kind!="water":continue
		var dims:Vector3=prop.size
		var size:=Vector2(dims.x,dims.z)
		if prop.turn%2:size=Vector2(size.y,size.x)
		var pos:Vector3=prop.position
		var hole:=Rect2(Vector2(pos.x,pos.z)-size*.5,size)
		var next:Array[Rect2]=[]
		for slab in slabs:
			var cut:=slab.intersection(hole)
			if not cut.has_area():
				next.append(slab);continue
			for part in [Rect2(slab.position,Vector2(slab.size.x,cut.position.y-slab.position.y)),
					Rect2(Vector2(slab.position.x,cut.end.y),Vector2(slab.size.x,slab.end.y-cut.end.y)),
					Rect2(Vector2(slab.position.x,cut.position.y),Vector2(cut.position.x-slab.position.x,cut.size.y)),
					Rect2(Vector2(cut.end.x,cut.position.y),Vector2(slab.end.x-cut.end.x,cut.size.y))]:
				if part.has_area():next.append(part)
		slabs=next
	for slab in slabs:
		var c:=slab.get_center()
		yard.box(Vector3(c.x,-.42,c.y),Vector3(slab.size.x,.84,slab.size.y),yard.apron_mat,grid)

func vertex(surface:SurfaceTool,p:Vector3,normal:Vector3)->void:
	surface.set_normal(normal)
	surface.set_uv(Vector2(p.x,p.z)*.20)
	surface.add_vertex(p)

func make_streets(yard,grid:Node3D,plan:Dictionary)->void:
	var surface:=SurfaceTool.new()
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	var points:PackedVector3Array=plan.points
	var edges:PackedInt32Array=plan.edges
	var line:Material=yard.paint("e9dab9")
	for i in range(0,edges.size(),2):
		var a:=points[edges[i]]+Vector3.UP*.052
		var b:=points[edges[i+1]]+Vector3.UP*.052
		var dir:=a.direction_to(b)
		var side:=dir.cross(Vector3.UP).normalized()
		var normal:=side.cross(dir).normalized()
		var w:=side*HALF_ROAD
		for p:Vector3 in [a-w,b-w,b+w,a-w,b+w,a+w]:
			vertex(surface,p,normal)
		var length:=a.distance_to(b)
		for j in range(5,ceili(length-4),7):
			yard.beam(a+dir*j+normal*.035,a+dir*minf(j+2.4,length-3)+normal*.035,.11,line,grid)
		if maxf(a.y,b.y)>.5:
			var deck:MeshInstance3D=yard.box((a+b)*.5-normal*.30,Vector3(HALF_ROAD*2,.53,length+.12),yard.paint("747b77"),grid)
			deck.basis=Basis.looking_at(dir,Vector3.UP)
			for sign_side:int in [-1,1]:
				var edge:=side*(HALF_ROAD*sign_side)
				yard.beam(a+edge+Vector3.UP*.72,b+edge+Vector3.UP*.72,.18,line,grid)
				for j in range(1,ceili(length),4):
					var foot:=a+dir*j+edge
					yard.beam(foot,foot+Vector3.UP*.75,.12,yard.paint("536367"),grid)
		else:
			for sign_side:int in [-1,1]:
				var edge:=side*((HALF_ROAD-.25)*sign_side)+normal*.036
				for j in range(4,floori(length-4),2):
					var end:=minf(j+2,length-4)
					var mid:=a+edge+dir*((j+end)*.5)
					if has_adjacent_road(mid,i,plan):continue
					yard.beam(a+dir*j+edge,a+dir*end+edge,.09,line,grid)
	for p in points:
		if p.y>0:continue # Raised ramp sections meet edge to edge.
		var center:=p+Vector3.UP*.052
		for j in 24:
			var a:=j*TAU/24
			var b:=(j+1)*TAU/24
			vertex(surface,center,Vector3.UP)
			vertex(surface,center+Vector3(sin(b),0,cos(b))*HALF_ROAD,Vector3.UP)
			vertex(surface,center+Vector3(sin(a),0,cos(a))*HALF_ROAD,Vector3.UP)
	yard.mesh_node(surface.commit(),yard.road_mat,Vector3.ZERO,grid)
	var brass:Material=yard.paint("f4c06d")
	for id:int in plan.forks:
		var c:Vector3=points[id]+Vector3.UP*.10
		var corners:=[Vector3.FORWARD,Vector3.RIGHT,Vector3.BACK,Vector3.LEFT]
		for side in 4:
			yard.beam(c+corners[side]*1.2,c+corners[(side+1)%4]*1.2,.15,brass,grid)

func has_adjacent_road(p:Vector3,own_edge:int,plan:Dictionary)->bool:
	for i in range(0,plan.edges.size(),2):
		if i==own_edge:continue
		var a:Vector3=plan.points[plan.edges[i]]
		var b:Vector3=plan.points[plan.edges[i+1]]
		if Geometry3D.get_closest_point_to_segment(p,a,b).distance_to(p)<HALF_ROAD+.5:return true
	return false

func drum(yard,rig:Node3D,at:Vector3,base:float,top:float,height:float,color:String)->MeshInstance3D:
	var mesh:=CylinderMesh.new()
	mesh.bottom_radius=base;mesh.top_radius=top;mesh.height=height;mesh.radial_segments=16;mesh.rings=1
	return yard.mesh_node(mesh,yard.paint(color),at,rig)

func make_landmark(yard,grid:Node3D,prop:Dictionary)->void:
	var rig:=Node3D.new()
	grid.add_child(rig)
	rig.position=prop.position
	rig.rotation.y=prop.turn*PI*.5
	var s:Vector3=prop.size
	var steel:Material=yard.paint("536267")
	var ochre:Material=yard.paint("deab55")
	match prop.kind:
		"gantry":
			var truss:Material=yard.paint("af722d" if s.y<10 else "49777b")
			for side in [-1,1]:
				var x:float=side*s.x*.5
				for z in [-1,1]:
					yard.beam(Vector3(x,0,z*s.z),Vector3(x-side*.5,s.y,z*.5),.34,truss,rig)
				yard.beam(Vector3(x,s.y*.26,-s.z*.8),Vector3(x,s.y*.69,s.z*.6),.16,steel,rig)
			for y in [s.y,s.y+1.1]:
				yard.beam(Vector3(-s.x*.5,y,0),Vector3(s.x*.5,y,0),.36,truss,rig)
			for i in 8:
				var x:=s.x*(i/8.0-.5)
				yard.beam(Vector3(x,s.y+(i%2)*1.1,0),Vector3(x+s.x/8,s.y+((i+1)%2)*1.1,0),.18,truss,rig)
			if s.y<10:
				yard.box(Vector3(-2,s.y+.6,0),Vector3(2.7,2.3,2.0),ochre,rig)
				yard.beam(Vector3(0,s.y,0),Vector3(0,s.y*.42,0),.08,steel,rig)
		"clock":
			yard.box(Vector3.UP*.3,Vector3(5,.6,5),steel,rig)
			yard.box(Vector3.UP*3.6,Vector3(2.8,6.6,2.8),yard.paint("9b664f"),rig)
			yard.box(Vector3.UP*7.8,Vector3(3.7,2.8,3.7),yard.paint("374e51"),rig)
			for face in 4:
				var dial:=Node3D.new();rig.add_child(dial);dial.rotation.y=face*PI*.5
				var disc:=drum(yard,dial,Vector3(0,7.8,1.88),1.03,1.03,.14,"f1dfb4")
				disc.rotation.x=PI/2
				yard.beam(Vector3(0,7.8,2),Vector3(.56,8.18,2),.10,steel,dial)
				yard.beam(Vector3(0,7.8,2),Vector3(-.14,8.61,2),.09,steel,dial)
			var roof:=drum(yard,rig,Vector3.UP*10.0,2.86,.16,1.7,"507d75")
			roof.mesh.radial_segments=4;roof.rotation.y=PI/4
		"market":
			yard.box(Vector3.UP*.8,Vector3(s.x,.95,s.z),yard.paint("89644c"),rig)
			for x in [-1,1]:
				for z in [-1,1]:
					yard.box(Vector3(x*(s.x*.49),s.y*.50,z*(s.z*.49)),Vector3(.12,s.y,.12),steel,rig)
			for stripe in 6:
				var x:float=s.x*((stripe+.5)/6-.5)
				var canvas:Material=yard.paint("c26442" if stripe%2==0 else "e9d6a4")
				yard.box(Vector3(x,s.y,0),Vector3(s.x/6,.15,s.z+.35),canvas,rig)
				yard.box(Vector3(x,s.y-.2,s.z*.5+.17),Vector3(s.x/6,.4,.12),canvas,rig)
		"kiln":
			drum(yard,rig,Vector3.UP*(s.y*.34),s.x*.50,s.x*.44,s.y*.68,"9c5941")
			drum(yard,rig,Vector3.UP*(s.y*.79),s.x*.44,s.x*.23,s.y*.23,"b56d4c")
			drum(yard,rig,Vector3.UP*(s.y*1.04),s.x*.23,s.x*.18,s.y*.28,"534e48")
			for y in [.22,.59]:drum(yard,rig,Vector3.UP*(s.y*y),s.x*(.51-y*.08),s.x*(.51-y*.08),.15,"4c4d49")
		"buoy":
			drum(yard,rig,Vector3.UP*.35,s.x*.5,s.x*.45,.7,"4b5c58")
			drum(yard,rig,Vector3.UP*(s.y*.34),s.x*.44,s.x*.15,s.y*.55,"b95137")
			drum(yard,rig,Vector3.UP*(s.y*.73),s.x*.10,s.x*.10,s.y*.32,"f0ce80")
			drum(yard,rig,Vector3.UP*s.y*.95,.50,.03,.65,"b95137")
		"store":
			yard.box(Vector3.UP*s.y*.5,s,yard.metal_texture("92b6b8",Vector2.ZERO),rig)
			for x in [-.25,.25]:
				yard.box(Vector3(s.x*x,s.y*.34,s.z*.5+.06),Vector3(s.x*.33,s.y*.64,.14),steel,rig)
				drum(yard,rig,Vector3(s.x*x,s.y+.35,0),.74,.75,.7,"83928f")
		"water":
			for sign_side:int in [-1,1]:
				yard.box(Vector3(sign_side*s.x*.5,-.3,0),Vector3(.42,1.5,s.z+.4),steel,rig)
				yard.box(Vector3(0,-.3,sign_side*s.z*.5),Vector3(s.x,1.5,.42),steel,rig)
				for j in range(2,int(s.z),5):
					yard.box(Vector3(sign_side*(s.x*.5+.2),.45,j-s.z*.5),Vector3(.44,.9,.44),ochre,rig)
		"cargo":
			var layers:=2 if s.y>3 else 1
			for i in layers:
				var cladding:Material=yard.metal_texture("9d5846" if (rig.position.x+rig.position.z+i*8)>0 else "516e72",Vector2.ZERO)
				var h:=s.y/layers
				yard.box(Vector3(0,(i+.5)*h,0),Vector3(s.x,h-.06,s.z),cladding,rig)
				for j in range(1,int(s.z)*2):
					for side in [-1,1]:
						yard.box(Vector3(side*s.x*.5,(i+.5)*h,j*.5-s.z*.5),Vector3(.10,h-.14,.09),cladding,rig)
				for side in [-1,1]:
					yard.box(Vector3(side*s.x*.3,(i+.5)*h,-s.z*.5),Vector3(.06,h-.18,.12),steel,rig)
		"track":
			var mast:=Vector3(s.x*.40,0,-s.z*.29)
			yard.beam(mast,mast+Vector3.UP*5,.16,steel,rig)
			yard.box(mast+Vector3.UP*4.54,Vector3(.86,1.54,.46),yard.paint("283436"),rig)
			for dir in [-1,1]:
				yard.box(mast+Vector3(0,4.93,dir*.255),Vector3(.43,.36,.10),yard.paint("ebae59"),rig)
				yard.box(mast+Vector3(0,4.22,dir*.255),Vector3(.43,.36,.10),yard.paint("9b4538"),rig)
			yard.box(Vector3(0,.018,0),Vector3(s.x,.035,s.z),yard.paint("716a60"),rig)
			for j in range(0,int(s.z)):
				yard.box(Vector3(0,.08,j-s.z*.5+.45),Vector3(3.2,.10,.23),yard.paint("54493e"),rig)
			for x in [-.85,.85]:
				yard.box(Vector3(x,.16,0),Vector3(.11,.12,s.z),steel,rig)
		"booth","office","shed":
			yard.box(Vector3.UP*s.y*.5,s,yard.metal_texture("b4ae94",Vector2(1,0)),rig)
			yard.box(Vector3.UP*s.y*.69,Vector3(s.x+.06,s.y*.24,s.z+.06),yard.paint("38565a"),rig)
			yard.box(Vector3.UP*(s.y+.08),Vector3(s.x+.55,.18,s.z+.55),ochre if prop.kind=="booth" else steel,rig)
			if prop.kind=="booth":
				for x in [-1,1]:
					yard.box(Vector3(x*(s.x*.5+.25),.48,s.z*.56),Vector3(.18,.96,.18),ochre,rig)
