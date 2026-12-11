extends Control

const Course := preload("res://course.gd")
const FONT := preload("res://art/barlow-semibold.ttf")
const ROAD := Color("#526766")
const LINE := Color("#9fafa8")
const AMBER := Color("#ffba74")
const PAPER := Color("#f3efe0")
var sample:=PackedInt32Array()
var gate:=0

func update_position(s:PackedInt32Array,selected:int)->void:
	sample=s;gate=selected;queue_redraw()

func _draw()->void:
	if sample.is_empty():return
	var origin:=size*.5
	var hub:=Course.hub_of(sample)
	var local:=Course.point(sample)-Vector2(hub)*Course.SPACING
	# Pan along the driven street to the destination.
	var moving:=sample[Course.EXIT]>0
	var scale_factor:=.86 if not moving else .49
	var focus:=Vector2.ZERO if not moving else local
	var yaw:=sample[Course.YAW]*TAU/16384.0
	for i in (2 if moving else 1):
		var center:=Vector2.ZERO if i==0 else Vector2(Course.NEIGHBORS[gate])*Course.SPACING
		var c:=origin+(center-focus).rotated(-Course.ROTATION)*scale_factor
		if sample[Course.LEVEL]+i>=Course.LEVELS:
			var finish:=c-Vector2(Course.NEIGHBORS[gate]).normalized().rotated(-Course.ROTATION)*33.8*scale_factor
			draw_string(FONT,finish+Vector2(-18,-5),"FINISH",HORIZONTAL_ALIGNMENT_CENTER,36,10,PAPER)
			continue
		Course.draw_plan(self,sample[Course.LEVEL]+i,c,scale_factor,4 if moving else 5,ROAD)
		for j in 8:
			var axis:=Vector2(Course.NEIGHBORS[j]).normalized().rotated(-Course.ROTATION)
			var from:=c+axis*(32*scale_factor)
			var end:Vector2=c+axis*(50*scale_factor if moving else 46)
			var selected:bool=(i==0 and j==gate) or (i==1 and (gate+4)%8==j)
			if not (moving and selected):
				draw_line(from,end,AMBER if selected else ROAD,3 if selected else 2,true)
			if not moving:
				var at:=c+axis*51
				draw_string(FONT,at+Vector2(-5,4),str(j+1),HORIZONTAL_ALIGNMENT_CENTER,10,11,PAPER if selected else LINE)
	if moving:
		var road:=Course.link(hub,gate)
		var line:=PackedVector2Array()
		for knot in road.knots:
			var p:=road.axis*knot.y+road.side*knot.x
			line.append(origin+(p-focus).rotated(-Course.ROTATION)*scale_factor)
		draw_polyline(line,AMBER,3,true)
	var car:=origin+(local-focus).rotated(-Course.ROTATION)*scale_factor
	var forward:=Vector2(sin(yaw),cos(yaw)).rotated(-Course.ROTATION)
	var right:=Vector2(forward.y,-forward.x)
	draw_colored_polygon(PackedVector2Array([car+forward*7,car-forward*4+right*4,car-forward*2,car-forward*4-right*4]),PAPER)
