extends RefCounted

const TOKENS := "res://atlas_tokens.css"
const FONTS := {
	"Barlow": preload("res://art/barlow-regular.ttf"),
	"Barlow SemiBold": preload("res://art/barlow-semibold.ttf"),
	"Liberation Mono": preload("res://art/mono.ttf")
}
# The release has no diagnostics on the canvas or console.
const DEBUG := false
static var values: Dictionary = {}
static var faces: Dictionary = {}
static var reduce_animation := -1

static func configure_debug(tree: SceneTree) -> void:
	if DEBUG and OS.is_debug_build():
		return
	tree.debug_collisions_hint = false
	tree.debug_navigation_hint = false
	tree.debug_paths_hint = false
	tree.root.debug_draw = Viewport.DEBUG_DRAW_DISABLED

static func value(key: String) -> String:
	if values.is_empty():
		for line in FileAccess.get_file_as_string(TOKENS).split("\n"):
			var declaration := line.strip_edges()
			if declaration.begins_with("--"):
				var parts := declaration.trim_prefix("--").trim_suffix(";").split(":", false, 1)
				values[parts[0]] = parts[1].strip_edges().trim_prefix("\"").trim_suffix("\"")
	return values.get(key, "")

static func px(key: String) -> int:
	return value(key).to_int()

static func color(key: String) -> Color:
	return Color.from_string(value(key), Color.TRANSPARENT)

static func font(role: String) -> Font:
	if not faces.has(role):
		var face := FontVariation.new()
		face.base_font = FONTS[value("font-" + role)]
		var ts := TextServerManager.get_primary_interface()
		face.opentype_features = {ts.name_to_tag("tnum"): 1}
		if role == "label":
			face.spacing_glyph = roundi(px("type-12") * value("label-tracking").trim_suffix("em").to_float())
		faces[role] = face
	return faces[role]

static func label(raw: Variant, fallback := "—") -> String:
	if typeof(raw) != TYPE_STRING and typeof(raw) != TYPE_STRING_NAME:
		return fallback
	var result := str(raw).strip_edges()
	return fallback if result.to_lower() in ["", "null", "undefined", "nan", "[object object]", "true", "false", "{}", "[]"] else result

static func count(number: int) -> String:
	return str(number) if number >= 0 else "—"

static func terminal(index: int) -> String:
	return "%02d" % (index + 1) if index >= 0 else "—"

static func exit_letter(index: int) -> String:
	return "ABCDEFGH"[index] if index >= 0 and index < 8 else "—"

static func time(seconds: float) -> String:
	if not is_finite(seconds) or seconds < 0.0:
		return "—"
	var cs := roundi(seconds * 100.0)
	return "%d:%02d.%02d" % [floori(cs / 6000.0), floori(cs / 100.0) % 60, cs % 100]

static func text(content: String, role: String, token: String, color_key: String) -> Label:
	var node := Label.new()
	node.text = label(content, "")
	node.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var face := font(role)
	var size_px := px(token)
	node.add_theme_font_override("font", face)
	node.add_theme_font_size_override("font_size", size_px)
	node.add_theme_color_override("font_color", color(color_key))
	node.add_theme_constant_override("line_spacing", maxi(0, px(token.replace("type-", "leading-")) - ceili(face.get_height(size_px))))
	return node

static func surface(bg: String, border: String, padding: int, radius: int) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.draw_center = not bg.is_empty()
	if box.draw_center: box.bg_color = color(bg)
	if not border.is_empty():
		box.set_border_width_all(px("hairline"))
		box.border_color = color(border)
	box.set_corner_radius_all(radius)
	for side in [SIDE_LEFT, SIDE_TOP, SIDE_RIGHT, SIDE_BOTTOM]:
		box.set_content_margin(side, padding)
	return box

static func button(control: Button, primary := false) -> void:
	var radius := px("radius-button")
	var fg := "paper" if primary else "ink"
	var bg := "accent" if primary else "paper"
	control.focus_mode = Control.FOCUS_ALL
	control.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	control.custom_minimum_size.y = px("control-height")
	control.add_theme_font_override("font", font("display"))
	control.add_theme_font_size_override("font_size", px("type-16"))
	for state in ["normal", "hover", "pressed", "disabled", "hover_pressed"]:
		var box := surface(bg, bg if primary else "line", px("space-8"), radius)
		var colour := color(fg)
		match state:
			"hover": box.bg_color = box.bg_color.lerp(color("ink" if primary else "land"), .14 if primary else .65)
			"pressed", "hover_pressed": box.bg_color = box.bg_color.lerp(color("ink" if primary else "land"), .28 if primary else 1.0)
			"disabled":
				box.bg_color = color("land")
				box.border_color = color("line")
				colour = color("ink-muted")
		control.add_theme_stylebox_override(state, box)
		control.add_theme_color_override("font_color" if state == "normal" else "font_" + state + "_color", colour)
	control.add_theme_color_override("font_focus_color", color(fg))
	var ring := surface("", "ink", 0, radius)
	ring.set_border_width_all(px("focus-width"))
	for side in [SIDE_LEFT, SIDE_TOP, SIDE_RIGHT, SIDE_BOTTOM]: ring.set_expand_margin(side, px("focus-width"))
	control.add_theme_stylebox_override("focus", ring)

static func reduced_motion() -> bool:
	if reduce_animation < 0:
		reduce_animation = int(DisplayServer.accessibility_should_reduce_animation() == 1 or OS.get_environment("GHOSTLINE_REDUCED_MOTION") == "1")
		if not reduce_animation and OS.get_name() == "Linux" and FileAccess.file_exists("/usr/bin/gsettings"):
			var output: Array = []
			if OS.execute("/usr/bin/gsettings", ["get", "org.gnome.desktop.interface", "enable-animations"], output) == 0 and not output.is_empty():
				reduce_animation = int(str(output[0]).strip_edges() == "false")
	return reduce_animation == 1
