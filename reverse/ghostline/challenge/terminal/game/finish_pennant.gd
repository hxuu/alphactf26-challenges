extends Control

const LETTERING := preload("res://art/mono.ttf")
const NAVY := Color("#0d3038")
const TEAL := Color("#285253")
const CREAM := Color("#fff3d9")
const BRASS := Color("#d9ab64")
const VERMILION := Color("#c95c3c")

var flag_text := "":
	set(value):
		flag_text = value
		accessibility_name = value
		queue_redraw()

func _init() -> void:
	custom_minimum_size.y = 148
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mouse_filter = Control.MOUSE_FILTER_IGNORE

# Map a point in the flat pattern onto the folds and the swallowtail cut.
func cloth(u: float, v: float) -> Vector2:
	var width := size.x - 12.0
	var height := size.y - 21.0
	var notch := minf(36.0, width * .065) * maxf(0.0, (u - .8) / .2)
	var x := 5.0 + u * width - notch * (1.0 - absf(2.0 * v - 1.0))
	var ripple := (sin(u * TAU * 1.26 + .4) - sin(.4)) * height * .034
	var y := 9.0 + ripple + height * lerpf(v, .5, u * .12)
	return Vector2(x, y)

func patch(u0: float, u1: float, v0: float, v1: float, colour: Color) -> void:
	draw_colored_polygon(PackedVector2Array([
		cloth(u0, v0), cloth(u1, v0), cloth(u1, v1), cloth(u0, v1)
	]), colour)

func _draw() -> void:
	if size.x < 20.0 or size.y < 20.0:
		return
	var edge := PackedVector2Array()
	for i in range(33):
		edge.append(cloth(i / 32.0, 0.0))
	edge.append(cloth(1.0, .5))
	for i in range(32, -1, -1):
		edge.append(cloth(i / 32.0, 1.0))
	var shadow := edge.duplicate()
	for i in shadow.size():
		shadow[i] += Vector2(2.0, 4.0)
	draw_colored_polygon(shadow, Color("#182c3433"))

	# Two horizontal rows meet at the inner corner of the swallowtail.
	for i in range(40):
		var u0 := i / 40.0
		var u1 := (i + 1) / 40.0
		var a := NAVY.lerp(TEAL, .50 + .42 * sin(u0 * TAU * 1.6 + .4))
		var b := NAVY.lerp(TEAL, .50 + .42 * sin(u1 * TAU * 1.6 + .4))
		for row in range(2):
			var top := row * .5
			var bottom := top + .5
			draw_polygon(PackedVector2Array([
				cloth(u0, top), cloth(u1, top), cloth(u1, bottom), cloth(u0, bottom)
			]), PackedColorArray([a, b, b, a]))

	# Canvas binding, checked tape and two reinforced eyelets at the hoist.
	var binding := minf(15.0 / (size.x - 12.0), .06)
	var square := minf(8.0, size.x * .018)
	var band := square * 3.0 / (size.x - 12.0)
	patch(0.0, binding, 0.0, 1.0, Color("#ccba97"))
	var rows := maxi(4, roundi((size.y - 21.0) / square))
	for row in rows:
		for col in 3:
			if (row + col) % 2 == 0:
				patch(binding + col * band / 3.0, binding + (col + 1) * band / 3.0,
					float(row) / rows, float(row + 1) / rows, Color("#c4c4a7"))
	for v: float in [.12, .88]:
		var eye := cloth(binding * .5, v)
		draw_circle(eye, 3.3, Color("#66563d"), true, -1.0, true)
		draw_circle(eye, 2.7, BRASS, true, -1.0, true)
		draw_circle(eye, 1.35, NAVY, true, -1.0, true)

	for row in range(2):
		patch(.981, 1.0, row * .5, (row + 1) * .5, VERMILION)
	for hem: float in [.045, .955]:
		var seam := PackedVector2Array()
		for i in range(41):
			seam.append(cloth(lerpf(binding + band, .978, i / 40.0), hem))
		draw_polyline(seam, Color("#c6d0ad57"), 1.0, true)

	var left := cloth(binding + band, .5).x + 12.0
	var right := cloth(.978, .5).x - 10.0
	var area := Rect2(left, size.y * .19, maxf(1.0, right - left), size.y * .62)
	draw_lettering(area)

func draw_lettering(area: Rect2) -> void:
	if flag_text.is_empty():
		return
	var font_size := 26
	var lines := PackedStringArray([flag_text])
	# Prefer one unbroken token when it will read comfortably.
	while font_size > 19 and LETTERING.get_string_size(flag_text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x > area.size.x:
		font_size -= 1
	if LETTERING.get_string_size(flag_text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x > area.size.x:
		font_size = 24
		while font_size > 1:
			lines = wrap_token(area.size.x, font_size)
			if lines.size() * LETTERING.get_height(font_size) <= area.size.y:
				break
			font_size -= 1
	var line_height := LETTERING.get_height(font_size)
	var baseline := area.position.y + (area.size.y - line_height * lines.size()) * .5 + LETTERING.get_ascent(font_size)
	for line in lines:
		draw_string(LETTERING, Vector2(area.position.x, baseline), line, HORIZONTAL_ALIGNMENT_CENTER, area.size.x, font_size, CREAM)
		baseline += line_height

func wrap_token(width: float, font_size: int) -> PackedStringArray:
	var lines := PackedStringArray()
	var char_width := LETTERING.get_string_size("M", HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x
	var capacity := maxi(1, floori(width / char_width))
	var remaining := flag_text
	while remaining.length() > capacity:
		var span := remaining.left(capacity)
		var split := span.rfind("_") + 1
		if split < ceili(capacity * .55):
			split = capacity
		lines.append(remaining.left(split))
		remaining = remaining.substr(split)
	lines.append(remaining)
	return lines
