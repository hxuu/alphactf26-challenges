extends RefCounted
# FreightRecorder.readout(), with positions in centimetres in the port grid.
enum { LEVEL, X, Z, SPEED, EXIT, HUB_X, HUB_Z, YAW, LAST_EXIT, STAMP, EVENT, STEER, HEIGHT }
const LEVELS := 16
const SPACING := 200.0
const ROTATION := PI/8
const STAMP_ALPHABET := "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

static func stamp_text(stamp:int)->String:
	return STAMP_ALPHABET[stamp>>5]+STAMP_ALPHABET[stamp&31]
const NEIGHBORS := [Vector2i(0,1),Vector2i(1,1),Vector2i(1,0),Vector2i(1,-1),
	Vector2i(0,-1),Vector2i(-1,-1),Vector2i(-1,0),Vector2i(-1,1)]
static var layouts:Dictionary={}
static var profiles:Dictionary={}
static var geometry:=FreightRecorder.new()
const VISTAS:=["Lighthouse point","Iron bridge","Pine headland","Dock tunnel","Rail sidings","Container quay","Grain terminal","Ferry channel"]

class Link:
	var profile:int
	var gate:int
	var theme:int
	var length:float
	var knots:PackedVector2Array
	var distance:=PackedFloat32Array()
	var axis:Vector2
	var side:Vector2

	func _init(id:int,exit_id:int,samples:PackedVector2Array)->void:
		profile=id;gate=exit_id;theme=id%8;knots=samples
		length=knots[-1].y+32.0
		axis=Vector2(NEIGHBORS[gate]).normalized()
		side=Vector2(axis.y,-axis.x)
		distance.append(0)
		for i in range(1,knots.size()):
			distance.append(distance[-1]+knots[i].distance_to(knots[i-1]))

	func section(along:float)->int:
		if along<47:return 0
		if along>=length-47:return knots.size()-2
		return 1+mini(knots.size()-4,floori((along-47)/(length-94)*(knots.size()-3)))

	func offset(along:float)->float:
		var i:=section(along)
		return lerpf(knots[i].x,knots[i+1].x,inverse_lerp(knots[i].y,knots[i+1].y,along))

	func point(along:float)->Vector2:
		return axis*along+side*offset(along)

	func remaining(along:float)->int:
		var i:=section(along)
		var traveled:=lerpf(distance[i],distance[i+1],inverse_lerp(knots[i].y,knots[i+1].y,along))
		return maxi(0,roundi(distance[-1]-traveled-1.8))

	func elevation(along:float)->float:
		var peak:=0.0
		if gate%4==1:peak=6.0
		elif gate%2==0:
			if theme==1:peak=3.6
			elif theme==2:peak=5.0
			elif theme==7:peak=2.1
		var t:=clampf((along-47)/(length-94),0,1)
		return peak*pow(sin(PI*t),2)

static func link(hub:Vector2i,gate:int)->Link:
	var id:=geometry.link_profile(hub,gate)
	var key:=id*8+gate
	if not profiles.has(key):profiles[key]=Link.new(id,gate,geometry.link_knots(id,gate))
	return profiles[key]

static func layout(level:int)->Dictionary:
	level=clampi(level,0,LEVELS-1)
	if not layouts.has(level):
		var plan:=geometry.junction_plan(level)
		var graph:=AStar3D.new()
		for i in plan.points.size():graph.add_point(i,plan.points[i])
		for i in range(0,plan.edges.size(),2):graph.connect_points(plan.edges[i],plan.edges[i+1])
		var forks:=PackedInt32Array()
		for node in range(8,plan.points.size()):
			if graph.get_point_connections(node).size()>=3:forks.append(node)
		plan.graph=graph;plan.forks=forks;layouts[level]=plan
	return layouts[level]

static func nearby_fork(plan:Dictionary,position:Vector3)->int:
	var closest:=-1
	var distance:=12.0
	for id:int in plan.forks:
		var node:Vector3=plan.points[id]
		if absf(node.y-position.y)>1.8:continue
		var d:=position.distance_to(node)
		if d<distance:
			distance=d;closest=id
	return closest

static func sign_arrow(plan:Dictionary,fork:int,gate:int,yaw:float)->String:
	var path:PackedVector3Array=plan.graph.get_point_path(fork,gate)
	var direction:=path[1]-path[0]
	var turn:=angle_difference(yaw,atan2(direction.x,direction.z))
	return ["↑","↖","←","↙","↓","↘","→","↗"][posmod(roundi(turn/(PI/4)),8)]

static func on_map(point:Vector3)->Vector2:
	return Vector2(point.x,point.z).rotated(-ROTATION)

static func draw_plan(canvas:Control,level:int,center:Vector2,scale_factor:float,width:float,color:Color,detail:=false)->void:
	var plan:=layout(level)
	var points:PackedVector3Array=plan.points
	var edges:PackedInt32Array=plan.edges
	if detail:
		for prop:Dictionary in plan.props:
			if prop.kind=="gantry":continue
			var polygon:=PackedVector2Array()
			var dims:Vector3=prop.size
			for corner in [Vector2(-1,-1),Vector2(1,-1),Vector2(1,1),Vector2(-1,1)]:
				var offset:=Vector3(corner.x*dims.x,0,corner.y*dims.z)*.5
				var p:Vector3=prop.position+offset.rotated(Vector3.UP,prop.turn*PI*.5)
				polygon.append(center+on_map(p)*scale_factor)
			canvas.draw_colored_polygon(polygon,Color("#438293") if prop.kind=="water" else Color("#687e77"))
	for upper in [false,true]:
		for i in range(0,edges.size(),2):
			var a:=points[edges[i]]
			var b:=points[edges[i+1]]
			if (maxf(a.y,b.y)>0)!=upper:continue
			var start:=center+on_map(a)*scale_factor
			var end:=center+on_map(b)*scale_factor
			var surface:=Color("#dca86b") if upper else color
			if upper:canvas.draw_line(start,end,Color("#315056"),width+3,true)
			canvas.draw_line(start,end,surface,width,true)
			canvas.draw_circle(start,width*.5,surface,true,-1,true)
			canvas.draw_circle(end,width*.5,surface,true,-1,true)
	if detail:
		for id:int in plan.forks:
			var at:=center+on_map(plan.points[id])*scale_factor
			canvas.draw_colored_polygon(PackedVector2Array([at+Vector2(0,-4),at+Vector2(4,0),at+Vector2(0,4),at+Vector2(-4,0)]),Color("#f0b969"))

static func grid_to_world(x:float,z:float)->Vector3:
	return Vector3(x,0,z).rotated(Vector3.UP,ROTATION)

static func center(hub:Vector2i)->Vector3:
	return grid_to_world(hub.x*SPACING,hub.y*SPACING)

static func hub_of(s:PackedInt32Array)->Vector2i:
	return Vector2i(s[HUB_X],s[HUB_Z])

static func entry_of(s:PackedInt32Array)->int:
	return (s[LAST_EXIT]+4)%8

static func point(s:PackedInt32Array)->Vector2:
	return Vector2(s[X],s[Z])*.01

static func position_of(s:PackedInt32Array)->Vector3:
	var pos:=point(s)
	var result:=grid_to_world(pos.x,pos.y)
	result.y=s[HEIGHT]*.01
	if s[EXIT]:
		var road:=link(hub_of(s),s[EXIT]-1)
		result.y=road.elevation((pos-Vector2(hub_of(s))*SPACING).dot(road.axis))
	return result

static func nearest_exit(s:PackedInt32Array)->int:
	if s[EXIT]:return s[EXIT]-1
	var p:=point(s)-Vector2(hub_of(s))*SPACING
	var yaw:=s[YAW]*TAU/16384.0
	var ahead:=p+Vector2(sin(yaw),cos(yaw))*10
	return posmod(roundi(atan2(ahead.x,ahead.y)/(PI/4)),8)
