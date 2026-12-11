extends Control

const Course := preload("res://course.gd")
const S := preload("res://atlas_style.gd")
const BASE_PATH := "res://art/atlas_harbour.svg"
static var basemap: Texture2D
const SHAPE := Vector2(870, 490)

signal selected(level: int)
signal focused_level(level: int)
signal exit_selected(gate: int)

var inspected := 0
var current := 0
var marked := -1
var hover := -1
var detail := false:
	set(value):
		detail = value
		pointer_exit = -1
		hover = -1
		queue_redraw()
var exits: Array[String] = []
# Positions are in the geographical coordinates of the SVG.
var nodes: Array[Vector2] = [
	Vector2(54,149), Vector2(153,94), Vector2(238,94), Vector2(323,138),
	Vector2(425,104), Vector2(518,83), Vector2(626,128), Vector2(749,106),
	Vector2(749,338), Vector2(657,365), Vector2(570,404), Vector2(482,348),
	Vector2(383,348), Vector2(275,392), Vector2(189,369), Vector2(91,320)
]
var pointer_exit := -1
var row_exit := -1
var focused_exit := -1
var pulse := 1.0
var paper := S.color("paper")
var land := S.color("land")
var water := S.color("water")
var ink := S.color("ink")
var muted := S.color("ink-muted")
var line := S.color("line")
var accent := S.color("accent")

func _ready() -> void:
	clip_contents = true
	focus_mode = Control.FOCUS_ALL
	mouse_filter = Control.MOUSE_FILTER_STOP
	accessibility_name = "Terminal map"
	texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	if basemap == null:
		var source := FileAccess.get_file_as_string(BASE_PATH)
		for token in ["land", "water", "line", "ink-muted"]:
			source = source.replace("var(--"+token+")", S.value(token))
		var svg := Image.new()
		if svg.load_svg_from_string(source) == OK:
			svg.generate_mipmaps()
			basemap = ImageTexture.create_from_image(svg)
	mouse_exited.connect(func(): hover = -1; pointer_exit = -1; queue_redraw())
	focus_entered.connect(queue_redraw)
	focus_exited.connect(func(): focused_exit = -1; queue_redraw())
	set_process(false)

func set_level(selected_level: int, active: int) -> void:
	if inspected != selected_level:
		row_exit = -1
		pointer_exit = -1
		focused_exit = -1
		if not S.reduced_motion():
			pulse = 0.0
			set_process(true)
	inspected = clampi(selected_level, 0, nodes.size()-1)
	current = active
	queue_redraw()

func _process(dt: float) -> void:
	pulse = minf(1.0, pulse + dt * 1000.0 / maxf(1.0, S.px("motion-duration")))
	queue_redraw()
	if pulse >= 1.0:
		set_process(false)

func terminal_position(level: int) -> Vector2:
	var p := nodes[level] * size / SHAPE
	if size.y < 260 and size.y > 125:
		# Keep two reserved caption bands on the shallow tablet chart.
		var upper := maxf(83.0 / SHAPE.y * size.y, node_radius()+22.0)
		var lower := minf(404.0 / SHAPE.y * size.y, size.y-node_radius()-23.0)
		p.y = remap(nodes[level].y,83.0,404.0,upper,lower)
	return p

func set_hovered_exit(gate: int) -> void:
	row_exit = gate if gate >= 0 and gate < 8 else -1
	queue_redraw()

func highlighted_exit() -> int:
	if row_exit >= 0:
		return row_exit
	if pointer_exit >= 0:
		return pointer_exit
	return focused_exit

func exit_direction(gate: int) -> Vector2:
	var a := (gate + .5) * TAU / 8
	return Vector2(sin(a), cos(a))

func exit_radius() -> float:
	return minf(size.x * .215, size.y * .354)

func exit_position(gate: int) -> Vector2:
	return size * .5 + exit_direction(gate) * exit_radius()

func gate_radius() -> float:
	return clampf(exit_radius() * .125, 9.0, 16.0)

func exit_label_rect(gate: int) -> Rect2:
	var p := exit_position(gate)
	var gap := gate_radius() + 5.0
	var margin := maxf(4.0, minf(16.0, size.x * .025))
	var left := exit_direction(gate).x < 0.0
	var start := margin if left else p.x + gap
	var end := p.x - gap if left else size.x - margin
	return Rect2(start, p.y - 11, maxf(0.0, end - start), 22)

func junction_hit(point: Vector2) -> int:
	for i in exits.size():
		if point.distance_to(exit_position(i)) <= gate_radius() + 2.0:
			return i
		if exit_label_rect(i).has_point(point):
			return i
	for i in exits.size():
		var a := size * .5 + exit_direction(i) * exit_radius() * .71
		var b := exit_position(i)
		if point.distance_to(Geometry2D.get_closest_point_to_segment(point, a, b)) <= 5.5:
			return i
	return -1

func _gui_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed:
		var code: int = event.keycode
		if code in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
			if detail and focused_exit >= 0:
				exit_selected.emit(focused_exit)
			elif not detail:
				selected.emit(inspected)
			accept_event()
		elif code in [KEY_LEFT, KEY_RIGHT, KEY_UP, KEY_DOWN, KEY_HOME, KEY_END]:
			if detail:
				var step := -1 if code in [KEY_LEFT,KEY_UP] else 1
				focused_exit = posmod((focused_exit if focused_exit >= 0 else marked) + step, 8)
				if code == KEY_HOME: focused_exit = 0
				if code == KEY_END: focused_exit = 7
				queue_redraw()
			else:
				var next := inspected
				if code == KEY_HOME: next = 0
				if code == KEY_END: next = 15
				if code == KEY_DOWN and inspected < 8: next = 15 - inspected
				if code == KEY_UP and inspected >= 8: next = 15 - inspected
				if code in [KEY_LEFT, KEY_RIGHT]:
					var step := -1 if code == KEY_LEFT else 1
					next = clampi(inspected + step, 0, 7) if inspected < 8 else clampi(inspected - step, 8, 15)
				if next != inspected:
					focused_level.emit(next)
			accept_event()
		return
	if event is InputEventMouseMotion or event is InputEventMouseButton:
		var p: Vector2 = event.position
		var index := -1
		if detail:
			index = junction_hit(p)
			pointer_exit = index
		else:
			for i in nodes.size():
				if terminal_position(i).distance_to(p) <= node_radius() + 4.0:
					index = i
					break
			hover = index
		mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if index >= 0 else Control.CURSOR_ARROW
		queue_redraw()
		if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed and index >= 0:
			grab_focus()
			if detail: exit_selected.emit(index)
			else: selected.emit(index)
			accept_event()

func _draw() -> void:
	if size.x < 5 or size.y < 5: return
	if detail:
		draw_junction()
	else:
		draw_overview()
	draw_rect(Rect2(Vector2(.5,.5),size-Vector2.ONE), line, false, 1.0, true)

func node_radius() -> float:
	return minf(S.px("node-size") * .5, maxf(9.0, size.x * .038))

# Keep the bends at 45 degrees even when the atlas card changes aspect ratio.
func track(a: Vector2, b: Vector2) -> PackedVector2Array:
	var delta := b - a
	var diag := minf(absf(delta.x), absf(delta.y))
	var bend := Vector2(signf(delta.x), signf(delta.y)) * diag
	var spare := delta - bend
	if diag < .5 or spare.length() < .5:
		return PackedVector2Array([a,b])
	return PackedVector2Array([a, a+spare*.5, a+spare*.5+bend, b])

func label_at(value: String, p: Vector2, face: Font, px: int, color: Color, centered := false) -> void:
	var width := face.get_string_size(value,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x
	var baseline := (face.get_ascent(px) - face.get_descent(px)) * .5
	draw_string(face,p + Vector2(-width*.5 if centered else 0.0,baseline),value,HORIZONTAL_ALIGNMENT_LEFT,-1,px,color)

func draw_overview() -> void:
	if basemap:
		draw_texture_rect(basemap, Rect2(Vector2.ZERO,size), false)
	var water_center := Vector2(size.x*.47, size.y*.50)
	if highlighted_exit() < 0:
		label_at("PORT MERIDIAN",water_center,S.font("label"),S.px("type-16") if size.x>470 else S.px("type-12"),Color(paper,.74),true)
	if size.y >= 145:
		var label_px := S.px("type-12") if size.x >= 550 else S.px("type-11")
		label_at("NORTH BASIN",Vector2(size.x*.047,maxf(12,size.y*.080)),S.font("label"),label_px,muted)
		var south_x := size.x*.54
		if size.y<345:
			south_x = size.x - S.font("label").get_string_size("SOUTH FREIGHT YARDS",HORIZONTAL_ALIGNMENT_LEFT,-1,label_px).x - 16.0
		label_at("SOUTH FREIGHT YARDS",Vector2(south_x,minf(size.y-11,size.y*.923)),S.font("label"),label_px,muted)
	if size.x > 650 and size.y > 340:
		var wharf := Vector2(122,244)*size/SHAPE
		draw_line(wharf + Vector2(-6,-3),Vector2(118,232)*size/SHAPE,Color(paper,.65),1,true)
		label_at("Pilot Pier",wharf+Vector2(0,3),S.font("body"),S.px("type-12"),Color(paper,.88))
		var quay := Vector2(612,248)*size/SHAPE
		draw_line(quay+Vector2(-7,3),Vector2(567,254)*size/SHAPE,Color(paper,.65),1,true)
		label_at("Cargo Pier",quay,S.font("body"),S.px("type-12"),Color(paper,.88))
	for i in range(1,nodes.size()):
		var a := terminal_position(i-1)
		var b := terminal_position(i)
		var width := float(S.px("route-width"))
		var color := accent if i<=current else muted
		if i == 8:
			var north_edge := Vector2(a.x,179.0/SHAPE.y*size.y)
			var south_edge := Vector2(a.x,289.0/SHAPE.y*size.y)
			draw_line(a,north_edge,color,width,true)
			draw_line(north_edge,south_edge,paper,width,true)
			draw_line(south_edge,b,color,width,true)
		else:
			var path := track(a,b)
			draw_polyline(path,color,width,true)
			for j in range(1,path.size()-1):
				draw_circle(path[j],width*.5,color,true,-1,true)
	for i in nodes.size():
		var p := terminal_position(i)
		var r := node_radius()
		var selected_node := i == inspected
		var completed := i < current
		var active := i == current
		draw_circle(p,r+1.7,paper,true,-1,true)
		if selected_node or active or completed:
			var fill := accent if selected_node else ink if completed else paper
			draw_circle(p,r,fill,true,-1,true)
			if active and not selected_node:
				draw_arc(p,r,0,TAU,64,ink,2.0,true)
				draw_arc(p,r+3.0,0,TAU,64,accent,1.4,true)
		else:
			draw_circle(p,r,paper,true,-1,true)
			for dash in 11:
				var angle := TAU*dash/11.0
				draw_arc(p,r-.65,angle,angle+TAU*.068,8,muted,1.45,true)
		if selected_node or i == hover:
			var outer := r+3.1+(1.0-pulse)*3.5 if selected_node else r+3.1
			draw_arc(p,outer,0,TAU,64,accent if selected_node else muted,2.0,true)
		if has_focus() and selected_node:
			draw_arc(p,r+6.6,0,TAU,64,ink,1.3,true)
		var node_px := S.px("type-16") if r>=15.5 else S.px("type-14") if r>=12.5 else S.px("type-12")
		label_at(S.terminal(i),p,S.font("mono"),node_px,paper if (selected_node or completed) else ink,true)
	draw_finish_marker()
	if highlighted_exit()>=0 and highlighted_exit()<exits.size(): draw_exit_inset(highlighted_exit())

func draw_finish_marker() -> void:
	var p := terminal_position(15)
	var r := node_radius()
	var pill := Rect2(p.x-25.0, p.y-r-23.0, 50.0, 17.0)
	if p.x > r+63.0:
		pill.position = Vector2(p.x-r-57.0,p.y-8.5)
		draw_line(p+Vector2.LEFT*(r+1),Vector2(pill.end.x,p.y),ink,1.4,true)
	else:
		draw_line(p+Vector2.UP*(r+1),Vector2(p.x,pill.end.y),ink,1.4,true)
	draw_style_box(S.surface("ink","",0,S.px("radius-tag")),pill)
	for row in 2:
		for col in 3:
			if (col+row)%2 == 0:
				draw_rect(Rect2(pill.position+Vector2(7+col*3,5+row*3),Vector2(3,3)),paper)
	label_at("WIN",pill.position+Vector2(20,8.4),S.font("mono"),S.px("type-11"),paper)

func draw_exit_inset(gate: int) -> void:
	# Keep the active bank and all sixteen terminals in view during row hover.
	var height := clampf(size.y*.21,43,77)
	var width := minf(size.x*.48,240)
	var rect := Rect2(Vector2(size.x*.47-width*.5,size.y*.5-height*.5),Vector2(width,height))
	draw_style_box(S.surface("paper","water",0,S.px("radius-button")),rect)
	var centre := rect.position + Vector2(height*.52,height*.5)
	var radius := height*.33
	draw_streets(centre,radius*.72/32.0,1.4)
	for i in 8:
		var end := centre+exit_direction(i)*radius
		draw_line(centre+exit_direction(i)*(radius*.62),end,accent if i==gate else muted,2.8 if i==gate else 1.3,true)
		if i==gate:draw_circle(end,3.3,accent,true,-1,true)
	var text_x := rect.position.x + height
	var text_w := rect.end.x - text_x - 6.0
	var meta := "Exit "+S.exit_letter(gate)
	label_at(meta,Vector2(text_x,rect.get_center().y-9),S.font("label"),S.px("type-11"),accent)
	var px := fit_size(exits[gate],text_w,S.px("type-16"),S.font("display"))
	label_at(exits[gate],Vector2(text_x,rect.get_center().y+9),S.font("display"),px,ink)

func fit_size(value:String, width:float, maximum:int, face:Font) -> int:
	for token in ["type-16","type-14","type-12","type-11"]:
		var px:=S.px(token)
		if px<=maximum and face.get_string_size(value,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x<=width:
			return px
	return S.px("type-11")

func draw_streets(center:Vector2, factor:float, width:float) -> void:
	var plan:=Course.layout(inspected)
	var points:PackedVector3Array=plan.points
	var edges:PackedInt32Array=plan.edges
	for elevated in [false,true]:
		# Stroke the casing as a pass so street intersections form continuous lanes.
		for under in [true,false]:
			var color:=ink if elevated and under else line if under else paper
			var stroke_width:=width+2 if under else width
			for e in range(0,edges.size(),2):
				var a:=points[edges[e]]
				var b:=points[edges[e+1]]
				if (maxf(a.y,b.y)>.01)!=elevated: continue
				var p:=center+Course.on_map(a)*factor
				var q:=center+Course.on_map(b)*factor
				draw_line(p,q,color,stroke_width,true)
				draw_circle(p,stroke_width*.5,color,true,-1,true)
				draw_circle(q,stroke_width*.5,color,true,-1,true)
	for fork:int in plan.forks:
		var p:=center+Course.on_map(points[fork])*factor
		draw_circle(p,maxf(1,width*.23),muted,true,-1,true)

func draw_junction() -> void:
	draw_rect(Rect2(Vector2.ZERO,size),land)
	var center := size*.5
	var grid := 30.0
	var offset := center.posmodv(Vector2(grid,grid))
	for x in range(roundi(offset.x),ceili(size.x),int(grid)):
		draw_line(Vector2(x,0),Vector2(x,size.y),Color(line,.46),1,true)
	for y in range(roundi(offset.y),ceili(size.y),int(grid)):
		draw_line(Vector2(0,y),Vector2(size.x,y),Color(line,.46),1,true)
	var scale_factor:=exit_radius()*.72/32.0
	var plan:=Course.layout(inspected)
	for prop:Dictionary in plan.props:
		if prop.kind=="gantry":continue
		var shape:=PackedVector2Array()
		for corner in [Vector2(-1,-1),Vector2(1,-1),Vector2(1,1),Vector2(-1,1)]:
			var half:Vector3=prop.size*.5
			var v:=Vector3(corner.x*half.x,0,corner.y*half.z).rotated(Vector3.UP,prop.turn*PI*.5)
			shape.append(center+Course.on_map(prop.position+v)*scale_factor)
		draw_colored_polygon(shape, Color(water,.83) if prop.kind=="water" else Color(line,.66))
	var road_width:=clampf(exit_radius()*.08,4.0,11.0)
	draw_streets(center,scale_factor,road_width)
	var hovered:=highlighted_exit()
	for i in exits.size():
		var p:=exit_position(i)
		var direction:=exit_direction(i)
		var start:=center+direction*(32.0*scale_factor)
		var highlighted:=i==hovered or i==marked
		draw_line(start,p,accent if highlighted else muted,road_width+2,true)
		draw_line(start,p,accent if highlighted else paper,road_width*.63,true)
		var r:=gate_radius()
		draw_circle(p,r+1.3,accent if highlighted else ink,true,-1,true)
		draw_circle(p,r,accent if highlighted else paper,true,-1,true)
		if i==hovered:draw_arc(p,r+3.1,0,TAU,48,accent,1.4,true)
		label_at(S.exit_letter(i),p,S.font("mono"),S.px("type-14") if r>11 else S.px("type-12"),paper if highlighted else ink,true)
		var text_rect:=exit_label_rect(i)
		var text_px:=fit_size(exits[i],text_rect.size.x,S.px("type-16"),S.font("display"))
		var left:=direction.x<0
		var width:=S.font("display").get_string_size(exits[i],HORIZONTAL_ALIGNMENT_LEFT,-1,text_px).x
		var x:=text_rect.end.x-width if left else text_rect.position.x
		label_at(exits[i],Vector2(x,p.y),S.font("display"),text_px,accent if highlighted else ink)
