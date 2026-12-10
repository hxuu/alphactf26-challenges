extends PanelContainer

const S := preload("res://atlas_style.gd")
const Course := preload("res://course.gd")

var map_card := PanelContainer.new()
var route_card := PanelContainer.new()
var sheet_toggle := Button.new()
var sheet_expanded := false
var exit_scroll := ScrollContainer.new()
var actions := HBoxContainer.new()

var game
var chart
var page := VBoxContainer.new()
var header := HBoxContainer.new()
var body := Control.new()
var authority: Label
var brand: Label
var port_name: Label
var masthead_slash: Label
var range_label: Label
var district: Label
var status: Label
var stats: HBoxContainer
var exits_heading: Label
var header_rule: ColorRect
var action_rule: ColorRect
var map_toolbar: HBoxContainer
var map_footer: HBoxContainer
var route_title: HBoxContainer
var short_sheet := false
var route_details := VBoxContainer.new()
var route_content := BoxContainer.new()
var metadata := VBoxContainer.new()
var exit_section := VBoxContainer.new()
var exit_list := VBoxContainer.new()
var entry_tags: Array[PanelContainer] = []
var marked_tags: Array[PanelContainer] = []
var active_rows: Array[StyleBoxFlat] = []
var plain_rows: Array[StyleBoxFlat] = []
var last_inspected := -1
var last_detail := false
var tier := -1
var hover_row := -1
var focus_row := -1
var panel_tween: Tween

func _column(gap: int) -> VBoxContainer:
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", gap)
	return box

func _row(gap: int) -> HBoxContainer:
	var box := HBoxContainer.new()
	box.add_theme_constant_override("separation", gap)
	return box

func _rule(parent: Control) -> ColorRect:
	var line := ColorRect.new()
	line.custom_minimum_size.y = S.px("hairline")
	line.color = S.color("line")
	line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(line)
	return line

func _stretch(control: Control) -> void:
	control.size_flags_horizontal = Control.SIZE_EXPAND_FILL

func _ellipsize(label: Label) -> void:
	label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_stretch(label)

func build(owner_game, map_chart) -> void:
	game = owner_game
	chart = map_chart
	page.add_theme_constant_override("separation", S.px("space-16"))
	add_child(page)
	header.add_theme_constant_override("separation", S.px("space-12"))
	page.add_child(header)
	brand = S.text("GHOSTLINE", "display", "type-28", "ink")
	header.add_child(brand)
	masthead_slash = S.text("/", "mono", "type-16", "ink-muted")
	header.add_child(masthead_slash)
	port_name = S.text("Port Meridian", "body", "type-16", "ink-muted")
	_ellipsize(port_name)
	header.add_child(port_name)
	authority = S.text("HARBOUR AUTHORITY   /   ROUTE BOOK", "label", "type-12", "ink-muted")
	authority.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	header.add_child(authority)
	_rule(page)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	page.add_child(body)
	body.add_child(map_card)
	body.add_child(route_card)
	_build_map()
	_build_route()
	body.resized.connect(_place_cards)
	# A wrapping caption reports its new minimum after the container has laid it out.
	map_card.minimum_size_changed.connect(_place_cards.call_deferred)
	route_card.minimum_size_changed.connect(_place_cards.call_deferred)
	resized.connect(_update_viewport)
	_update_viewport()

func _build_map() -> void:
	var inside := _column(S.px("space-8"))
	map_card.add_child(inside)
	map_toolbar = _row(S.px("space-8"))
	inside.add_child(map_toolbar)
	game.atlas_heading = S.text("Port atlas", "display", "type-40", "ink")
	_ellipsize(game.atlas_heading)
	map_toolbar.add_child(game.atlas_heading)
	game.detail_switch = Button.new()
	S.button(game.detail_switch)
	game.detail_switch.pressed.connect(func():
		chart.detail = not chart.detail
		if tier == 0: _set_sheet(false)
		game.inspect(game.inspected))
	map_toolbar.add_child(game.detail_switch)
	chart.size_flags_vertical = Control.SIZE_EXPAND_FILL
	inside.add_child(chart)
	map_footer = _row(S.px("space-8"))
	inside.add_child(map_footer)
	game.atlas_hint = S.text("", "body", "type-14", "ink-muted")
	_stretch(game.atlas_hint)
	game.atlas_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	map_footer.add_child(game.atlas_hint)
	range_label = S.text("%s–%s" % [S.terminal(0), S.terminal(Course.LEVELS - 1)], "mono", "type-12", "ink-muted")
	map_footer.add_child(range_label)

func _build_route() -> void:
	route_details.add_theme_constant_override("separation", S.px("space-8"))
	route_card.add_child(route_details)
	route_content.vertical = true
	route_content.size_flags_vertical = Control.SIZE_EXPAND_FILL
	route_content.add_theme_constant_override("separation", S.px("space-8"))
	route_details.add_child(route_content)
	metadata.add_theme_constant_override("separation", S.px("space-8"))
	_stretch(metadata)
	route_content.add_child(metadata)
	var registry := _row(S.px("space-8"))
	metadata.add_child(registry)
	game.stage_label = S.text("", "label", "type-12", "accent")
	registry.add_child(game.stage_label)
	district = S.text("", "label", "type-11", "ink-muted")
	_ellipsize(district)
	district.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	registry.add_child(district)
	route_title = _row(S.px("space-8"))
	metadata.add_child(route_title)
	game.region_label = S.text("", "display", "type-28", "ink")
	_ellipsize(game.region_label)
	route_title.add_child(game.region_label)
	S.button(sheet_toggle)
	sheet_toggle.pressed.connect(func(): _set_sheet(not sheet_expanded))
	route_title.add_child(sheet_toggle)
	stats = _row(S.px("space-12"))
	metadata.add_child(stats)
	stats.add_child(S.text("%s exits" % S.count(8), "body", "type-14", "ink-muted"))
	stats.add_child(S.text("·", "body", "type-14", "ink-muted"))
	status = S.text("", "body", "type-14", "ink-muted")
	stats.add_child(status)
	header_rule = _rule(route_content)
	exit_section.add_theme_constant_override("separation", S.px("space-8"))
	exit_section.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_stretch(exit_section)
	route_content.add_child(exit_section)
	exits_heading = S.text("Exits", "display", "type-16", "ink")
	exit_section.add_child(exits_heading)
	exit_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	exit_scroll.follow_focus = true
	exit_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	exit_section.add_child(exit_scroll)
	exit_list.add_theme_constant_override("separation", S.px("space-0"))
	_stretch(exit_list)
	exit_scroll.add_child(exit_list)
	for gate in 8:
		_build_exit(gate)
	action_rule = _rule(route_details)
	actions.add_theme_constant_override("separation", S.px("space-8"))
	route_details.add_child(actions)
	game.restart_button = Button.new()
	game.restart_button.text = "Restart game"
	game.restart_button.tooltip_text = "Restart at level 01 and clear all route marks."
	S.button(game.restart_button)
	game.restart_button.pressed.connect(game.restart_game)
	_stretch(game.restart_button)
	actions.add_child(game.restart_button)
	game.drive_button = Button.new()
	S.button(game.drive_button, true)
	game.drive_button.pressed.connect(game.start_or_resume)
	_stretch(game.drive_button)
	actions.add_child(game.drive_button)

func _build_exit(gate: int) -> void:
	var choice := Button.new()
	game.exit_buttons.append(choice)
	choice.focus_mode = Control.FOCUS_ALL
	choice.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	choice.custom_minimum_size.y = S.px("row-height")
	var idle := S.surface("", "", 0, S.px("radius-button"))
	var chosen := S.surface("land", "", 0, S.px("radius-button"))
	plain_rows.append(idle)
	active_rows.append(chosen)
	choice.add_theme_stylebox_override("normal", idle)
	choice.add_theme_stylebox_override("hover", chosen)
	choice.add_theme_stylebox_override("pressed", chosen)
	var focus := S.surface("", "ink", 0, S.px("radius-button"))
	focus.set_border_width_all(S.px("focus-width"))
	choice.add_theme_stylebox_override("focus", focus)
	choice.pressed.connect(game.mark_exit.bind(gate))
	choice.mouse_entered.connect(func(): hover_row = gate; _sync_hover())
	choice.mouse_exited.connect(func(): hover_row = -1; _sync_hover())
	choice.focus_entered.connect(func(): focus_row = gate; _sync_hover())
	choice.focus_exited.connect(func(): focus_row = -1; _sync_hover())
	exit_list.add_child(choice)
	var contents := _row(S.px("space-12"))
	contents.mouse_filter = Control.MOUSE_FILTER_IGNORE
	choice.add_child(contents)
	contents.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	contents.offset_left = S.px("space-8")
	contents.offset_right = -S.px("space-8")
	contents.add_child(S.text(S.exit_letter(gate), "mono", "type-14", "ink-muted"))
	var road := S.text("", "display", "type-16", "ink")
	game.road_rows.append(road)
	_ellipsize(road)
	contents.add_child(road)
	entry_tags.append(_tag(contents, "Entry", false))
	marked_tags.append(_tag(contents, "Marked", true))
	if gate < 7: _rule(exit_list)

func _tag(parent: Control, title: String, marked: bool) -> PanelContainer:
	var tag := PanelContainer.new()
	tag.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tag.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var style := S.surface("accent" if marked else "paper", "" if marked else "accent", 0, S.px("radius-tag"))
	for side in [SIDE_LEFT, SIDE_RIGHT]: style.set_content_margin(side, S.px("space-8"))
	for side in [SIDE_TOP, SIDE_BOTTOM]: style.set_content_margin(side, 2)
	tag.add_theme_stylebox_override("panel", style)
	tag.add_child(S.text(title, "mono", "type-11", "paper" if marked else "accent"))
	parent.add_child(tag)
	return tag

func _sync_hover() -> void:
	chart.set_hovered_exit(hover_row if hover_row >= 0 else focus_row)

func _set_sheet(expanded: bool) -> void:
	sheet_expanded = expanded
	_update_sections()
	_place_cards.call_deferred()

func _update_sections() -> void:
	var compact_map := short_sheet and not sheet_expanded
	var wide_book := short_sheet and sheet_expanded and size.x >= 520
	var target: Container = map_toolbar if compact_map else (metadata if wide_book else route_title)
	sheet_toggle.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN if wide_book else Control.SIZE_FILL
	if sheet_toggle.get_parent() != target:
		var retain_focus := sheet_toggle.has_focus()
		sheet_toggle.reparent(target, false)
		if retain_focus: sheet_toggle.grab_focus.call_deferred()
	map_card.visible = not short_sheet or not sheet_expanded
	map_footer.visible = not short_sheet
	route_content.visible = not compact_map
	action_rule.visible = not compact_map
	sheet_toggle.visible = tier == 0 or short_sheet
	if short_sheet:
		sheet_toggle.text = "Show map" if sheet_expanded else "Show exits"
		sheet_toggle.accessibility_name = sheet_toggle.text
	else:
		sheet_toggle.text = "Fewer exits" if sheet_expanded else "More exits"
		sheet_toggle.accessibility_name = "Collapse exit list" if sheet_expanded else "Expand exit list"
	var columns := tier == 1 or (short_sheet and size.x >= 520)
	route_content.vertical = not columns
	header_rule.custom_minimum_size = Vector2(S.px("hairline"), 0) if columns else Vector2(0, S.px("hairline"))
	route_content.add_theme_constant_override("separation", S.px("space-16") if columns else S.px("space-8"))
	metadata.size_flags_stretch_ratio = 5 if wide_book else (4 if columns else 1)
	exit_section.size_flags_stretch_ratio = 7 if wide_book else (8 if columns else 1)

func _update_viewport() -> void:
	if not is_instance_valid(game) or not is_instance_valid(game.drive_button): return
	var next_tier := 2 if size.x >= 1280 else (1 if size.x >= 768 else 0)
	var needs_short_sheet := next_tier < 2 and size.y < 520
	if tier != next_tier or short_sheet != needs_short_sheet:
		tier = next_tier
		short_sheet = needs_short_sheet
		var margin := S.px("space-8") if short_sheet else (S.px("space-16") if tier == 0 else S.px("space-24"))
		add_theme_stylebox_override("panel", S.surface("paper", "", margin, 0))
		var padding := S.px("space-8") if short_sheet else (S.px("space-12") if tier == 0 else S.px("space-16"))
		var surface := S.surface("paper", "line", padding, S.px("radius-card"))
		map_card.add_theme_stylebox_override("panel", surface)
		route_card.add_theme_stylebox_override("panel", surface)
		page.add_theme_constant_override("separation", S.px("space-8") if tier == 0 else S.px("space-16"))
		header.add_theme_constant_override("separation", S.px("space-4") if tier == 0 else S.px("space-12"))
		port_name.add_theme_font_size_override("font_size", S.px("type-14") if tier == 0 else S.px("type-16"))
		authority.text = "HARBOUR AUTHORITY\nROUTE BOOK" if tier == 0 else "HARBOUR AUTHORITY   /   ROUTE BOOK"
		authority.add_theme_font_size_override("font_size", S.px("type-11") if tier == 0 else S.px("type-12"))
		brand.add_theme_font_size_override("font_size", S.px("type-20") if tier == 0 else S.px("type-28"))
		var heading_size := "type-16" if short_sheet else ("type-28" if tier == 0 else "type-40")
		game.atlas_heading.add_theme_font_size_override("font_size", S.px(heading_size))
	_update_sections()
	var narrow_masthead := size.x < 360
	masthead_slash.visible = not narrow_masthead
	if tier == 0:
		brand.add_theme_font_size_override("font_size", S.px("type-16" if narrow_masthead else "type-20"))
	game.region_label.add_theme_font_size_override("font_size", S.px("type-20" if short_sheet else "type-28"))
	_place_cards.call_deferred()

func _place_cards() -> void:
	if body.size.x <= 0 or body.size.y <= 0: return
	var gap := S.px("space-16") if tier != 0 else S.px("space-8")
	var w := body.size.x
	var h := body.size.y
	if short_sheet and sheet_expanded:
		# Replace the compact map with the book so each view has room for its targets.
		route_card.position = Vector2.ZERO
		route_card.size = Vector2(w, h)
		return
	if tier == 2:
		var col := (w - 11.0 * gap) / 12.0
		var map_width := roundf(8.0 * col + 7.0 * gap)
		map_card.position = Vector2.ZERO
		map_card.size = Vector2(map_width, h)
		route_card.position = Vector2(map_width + gap, 0)
		route_card.size = Vector2(w - map_width - gap, h)
	else:
		var route_height: float
		var minimum := route_card.get_combined_minimum_size().y
		if short_sheet:
			route_height = minimum
		elif tier == 1:
			route_height = maxf(minimum, roundf(h * .40))
		else:
			var row_pitch := S.px("row-height") + S.px("hairline")
			var preview := maxf(minimum, minf(minimum + roundf(row_pitch * 2.7), roundf(h * .51)))
			var map_space := map_card.get_combined_minimum_size().y + minf(185.0, h * .25)
			route_height = maxf(preview, minf(roundf(h * .68), h - gap - map_space)) if sheet_expanded else preview
		var map_height := maxf(0, h - route_height - gap)
		map_card.position = Vector2.ZERO
		map_card.size = Vector2(w, map_height)
		route_card.position = Vector2(0, map_height + gap)
		route_card.size = Vector2(w, route_height)

func refresh(owner_game) -> void:
	var level: int = owner_game.inspected
	var active: int = owner_game.state[Course.LEVEL]
	var junction := S.label(Course.layout(level).name)
	owner_game.atlas_heading.text = junction if chart.detail else "Port atlas"
	owner_game.detail_switch.text = "Port atlas" if chart.detail else "View junction"
	owner_game.atlas_hint.text = "Choose an exit to mark it on your driving map." if chart.detail else "Select a terminal to inspect its eight exits."
	if chart.detail and Course.layout(level).kind == "ferry":
		owner_game.atlas_hint.text = "The amber ramp passes above the quay. Choose an exit to mark it."
	owner_game.stage_label.text = "TERMINAL " + S.terminal(level)
	district.text = S.label(owner_game.GROUPS[level / 2]).to_upper()
	owner_game.region_label.text = junction
	status.text = "Current" if level == active else ("Completed" if level < active else "Upcoming")
	var entry: int = owner_game.atlas_entry(level)
	for i in 8:
		var marked: bool = i == chart.marked
		var road := S.label(chart.exits[i])
		owner_game.road_rows[i].text = road
		entry_tags[i].visible = i == entry
		marked_tags[i].visible = marked
		var action := "Clear mark" if marked else "Mark"
		var choice: Button = owner_game.exit_buttons[i]
		choice.tooltip_text = "%s exit %s · %s" % [action, S.exit_letter(i), road]
		choice.accessibility_name = "Exit %s, %s%s%s" % [S.exit_letter(i), road, ", entry" if i == entry else "", ", marked" if marked else ""]
		choice.add_theme_stylebox_override("normal", active_rows[i] if marked else plain_rows[i])
	owner_game.drive_button.text = "%s level %s →" % ["Resume" if owner_game.connected_run else "Drive", S.terminal(mini(active, Course.LEVELS - 1))]
	if level != last_inspected or last_detail != chart.detail:
		if last_inspected >= 0 and is_visible_in_tree() and not S.reduced_motion():
			if panel_tween: panel_tween.kill()
			route_content.modulate.a = .94
			panel_tween = create_tween().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
			panel_tween.tween_property(route_content, "modulate:a", 1.0, S.value("motion-duration").to_int() / 1000.0)
		if level != last_inspected: exit_scroll.scroll_vertical = 0
		last_inspected = level
		last_detail = chart.detail
	_place_cards.call_deferred()
