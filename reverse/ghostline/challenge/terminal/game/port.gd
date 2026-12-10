extends Node

const Chart := preload("res://chart.gd")
const AtlasView := preload("res://atlas_view.gd")
const AtlasStyle := preload("res://atlas_style.gd")
const Course := preload("res://course.gd")
const Navigator := preload("res://navigator.gd")
const Yard := preload("res://yard.gd")
const RouteBook := preload("res://route_book.gd")
const FinishPennant := preload("res://finish_pennant.gd")
const REG := preload("res://art/barlow-regular.ttf")
const BOLD := preload("res://art/barlow-semibold.ttf")
const MONO := preload("res://art/mono.ttf")
const INK:=Color("#182a30")
const PAPER:=Color("#f2efdf")
const MUTED:=Color("#697975")
const RUST:=Color("#b44225")
const GROUPS:=["North Basin","Customs Wharf","East Quay","Signal Yard","Grain Harbour","West Basin","South Freight","Ferry Terminal"]

var sim:=RouteBook.new()
var net:=HarbourDispatch.new()
var yard:=Yard.new()
var chart:=Chart.new()
var atlas:=AtlasView.new()
var hud:=Control.new()
var modal:=CenterContainer.new()
var inspected:=0
var driving:=false
var connected_run:=false
var modal_action:=Callable()
var atlas_heading:Label
var atlas_hint:Label
var detail_switch:Button
var stage_label:Label
var region_label:Label
var road_rows:Array[Label]=[]
var drive_button:Button
var restart_button:Button
var level_hud:Label
var next_hud:Label
var speed_hud:Label
var message_hud:Label
var msg_ticks:=0
var radar:=Navigator.new()
var road_hint:Label
var gear_hud:Label
var steering_hud:Control
var help_panel:Control
var help_ticks:=110
var help_locked:=false
var route_board:PanelContainer
var board_title:Label
var board_rows:Array[Label]=[]
var board_held:=false
var marked:=PackedInt32Array()
var completed_entries:=PackedInt32Array()
var exit_buttons:Array[Button]=[]
var issued_flag:=""
var copy_flag_button:Button
var state:PackedInt32Array
var last_gate_name:=""
var leg_ticks:=0
var clean_leg:=true
var last_split:=""

func style(color:Color,padding:=0)->StyleBoxFlat:
	var s:=StyleBoxFlat.new();s.bg_color=color
	for side in [SIDE_LEFT,SIDE_TOP,SIDE_RIGHT,SIDE_BOTTOM]:s.set_content_margin(side,padding)
	return s

func panel(bg:Color,padding:int=0)->PanelContainer:
	var p:=PanelContainer.new();p.add_theme_stylebox_override("panel",style(bg,padding));return p

func txt(value:String,size:int,color:Color,font:Font=REG)->Label:
	var l:=Label.new();l.text=value;l.add_theme_font_override("font",font)
	l.add_theme_font_size_override("font_size",size);l.add_theme_color_override("font_color",color)
	l.mouse_filter=Control.MOUSE_FILTER_IGNORE
	return l

func button(value:String,action:Callable,primary:=false)->Button:
	var b:=Button.new();b.text=value;b.mouse_default_cursor_shape=Control.CURSOR_POINTING_HAND
	b.add_theme_font_override("font",BOLD);b.add_theme_font_size_override("font_size",18)
	for state_name in ["normal","hover","pressed","disabled"]:
		var bg:=RUST if primary else Color("#d6d9ca")
		if state_name=="hover":bg=bg.lightened(.13)
		if state_name=="pressed":bg=bg.darkened(.12)
		b.add_theme_stylebox_override(state_name,style(bg,9))
	b.add_theme_color_override("font_color",Color.WHITE if primary else INK)
	b.add_theme_color_override("font_hover_color",Color.WHITE if primary else INK)
	b.pressed.connect(action)
	return b

func row(gap:int=10)->HBoxContainer:
	var c:=HBoxContainer.new();c.add_theme_constant_override("separation",gap);return c

func column(gap:int=6)->VBoxContainer:
	var c:=VBoxContainer.new();c.add_theme_constant_override("separation",gap);return c

func rule(parent:Control,color:Color)->void:
	var l:=ColorRect.new();l.color=color;l.custom_minimum_size=Vector2(1,1);parent.add_child(l)

func expand(c:Control,horizontal:=true)->void:
	if horizontal:c.size_flags_horizontal=Control.SIZE_EXPAND_FILL
	else:c.size_flags_vertical=Control.SIZE_EXPAND_FILL

func _ready()->void:
	var launch_args:=OS.get_cmdline_args()
	var windowed:=launch_args.has("--windowed") or launch_args.has("-w") or launch_args.has("--resolution") or launch_args.has("--maximized")
	if DisplayServer.get_name() != "headless" and not OS.has_feature("editor") and not windowed:
		var window:=get_window()
		window.size=DisplayServer.screen_get_size(window.current_screen)
		window.mode=Window.MODE_FULLSCREEN
	AtlasStyle.configure_debug(get_tree())
	marked.resize(Course.LEVELS);marked.fill(-1)
	completed_entries.resize(Course.LEVELS);completed_entries.fill(-1)
	state=sim.readout()
	add_child(yard);add_child(net)
	var layer:=CanvasLayer.new();add_child(layer)
	layer.add_child(atlas);atlas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(hud);hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);hud.mouse_filter=Control.MOUSE_FILTER_IGNORE
	layer.add_child(modal);modal.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT);modal.visible=false
	atlas.build(self,chart);build_hud()
	net.ready_to_drive.connect(_session_started)
	net.receipt.connect(_receipt)
	net.recovered.connect(close_modal)
	net.problem.connect(_problem)
	chart.focused_level.connect(inspect)
	chart.exit_selected.connect(mark_exit)
	chart.selected.connect(func(level:int):chart.detail=true;inspect(level))
	show_map(0)
	get_window().min_size=Vector2i(320,360)

func _session_started(session_seed:int)->void:
	sim.start_session(session_seed)
	state=sim.readout()
	leg_ticks=0;clean_leg=true;last_split=""
	completed_entries.fill(-1)
	yard.reset_trip()
	message_hud.text=""
	connected_run=true
	close_modal()
	show_drive()

func instrument(accent:=false)->PanelContainer:
	var p:=PanelContainer.new()
	var bg:=style(Color("#102328ed"),12)
	bg.corner_radius_top_left=5;bg.corner_radius_top_right=5
	bg.corner_radius_bottom_left=5;bg.corner_radius_bottom_right=5
	bg.border_width_top=2;bg.border_color=Color("#e6aa68") if accent else Color("#536c6c")
	p.add_theme_stylebox_override("panel",bg)
	return p

func build_hud()->void:
	var margins:=MarginContainer.new()
	hud.add_child(margins);margins.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	for side in ["left","right","top","bottom"]:margins.add_theme_constant_override("margin_"+side,24)
	margins.mouse_filter=Control.MOUSE_FILTER_IGNORE
	var layout:=column(8);margins.add_child(layout)
	var top:=row(8);layout.add_child(top)
	help_panel=instrument();help_panel.size_flags_vertical=Control.SIZE_SHRINK_BEGIN;top.add_child(help_panel)
	help_panel.add_child(txt("A / D  Steer     W  Accelerate     S  Brake / reverse",17,PAPER,BOLD))
	var spacer:=Control.new();expand(spacer);top.add_child(spacer)
	var map_button:=button("M    Atlas",func():show_map(mini(state[0],Course.LEVELS-1)))
	map_button.custom_minimum_size=Vector2(105,42)
	map_button.size_flags_vertical=Control.SIZE_SHRINK_BEGIN;top.add_child(map_button)
	var sky:=Control.new();expand(sky,false);layout.add_child(sky)
	route_board=instrument(true);sky.add_child(route_board);route_board.hide()
	var board_content:=column(5);route_board.add_child(board_content)
	board_title=txt("",19,PAPER,BOLD);board_content.add_child(board_title)
	var board_grid:=GridContainer.new();board_grid.columns=2
	board_grid.add_theme_constant_override("h_separation",18)
	board_content.add_child(board_grid)
	for i in 8:
		var entry:=txt("",17,Color("#ffe0aa"),BOLD)
		board_grid.add_child(entry);board_rows.append(entry)
	message_hud=txt("",19,PAPER,BOLD);message_hud.add_theme_constant_override("outline_size",5)
	message_hud.add_theme_color_override("font_outline_color",INK);layout.add_child(message_hud)
	var footer:=row(12);layout.add_child(footer)
	var nav:=instrument(true);footer.add_child(nav)
	var nav_row:=row(14);nav.add_child(nav_row)
	radar.custom_minimum_size=Vector2(114,112);radar.clip_contents=true;nav_row.add_child(radar)
	var sep:=ColorRect.new();sep.color=Color("#466063");sep.custom_minimum_size.x=1;nav_row.add_child(sep)
	var labels:=column(0);labels.alignment=BoxContainer.ALIGNMENT_CENTER
	labels.custom_minimum_size.x=196;nav_row.add_child(labels)
	level_hud=txt("",13,Color("#b9c8bd"),MONO);labels.add_child(level_hud)
	next_hud=txt("",30,PAPER,BOLD);labels.add_child(next_hud)
	road_hint=txt("",16,Color("#ffc480"),BOLD);labels.add_child(road_hint)
	var air:=Control.new();expand(air);footer.add_child(air)
	var dash:=instrument();dash.size_flags_vertical=Control.SIZE_SHRINK_END;footer.add_child(dash)
	var dash_col:=column(2);dash.add_child(dash_col)
	var numerals:=row(6);dash_col.add_child(numerals)
	speed_hud=txt("0",48,PAPER,BOLD);speed_hud.horizontal_alignment=HORIZONTAL_ALIGNMENT_RIGHT
	speed_hud.custom_minimum_size.x=72;numerals.add_child(speed_hud)
	var units:=column(0);units.alignment=BoxContainer.ALIGNMENT_CENTER;numerals.add_child(units)
	gear_hud=txt("N",15,Color("#ffc480"),MONO);units.add_child(gear_hud)
	units.add_child(txt("km/h",15,Color("#c1cec4"),REG))
	steering_hud=Control.new();steering_hud.custom_minimum_size=Vector2(0,12);dash_col.add_child(steering_hud)
	steering_hud.draw.connect(draw_wheel)

func draw_wheel()->void:
	var w:=steering_hud.size.x
	var steer:=state[Course.STEER]/1000.0
	steering_hud.draw_line(Vector2(4,6),Vector2(w-4,6),Color("#57706e"),2,true)
	steering_hud.draw_line(Vector2(w*.5,2),Vector2(w*.5,10),Color("#b0beb6"),1,true)
	var at:=w*.5+steer*(w*.5-5)
	steering_hud.draw_circle(Vector2(at,6),3.5,Color("#ffc480"),true,-1,true)

func atlas_entry(level:int)->int:
	if level==state[Course.LEVEL]:return Course.entry_of(state)
	if not connected_run:return -1
	if level==state[Course.LEVEL]+1 and state[Course.EXIT]>0:
		return (state[Course.EXIT]-1+4)%8
	return completed_entries[level]

func mark_exit(gate:int)->void:
	var slot:=sim.gate_slot(inspected,gate,atlas_entry(inspected))
	marked[inspected]=-1 if marked[inspected]==slot else slot
	inspect(inspected)

func inspect(level:int)->void:
	inspected=clampi(level,0,Course.LEVELS-1)
	var entry:=atlas_entry(inspected)
	chart.exits.clear()
	for i in 8:chart.exits.append(AtlasStyle.label(sim.exit_name(inspected,i,entry)))
	chart.marked=sim.gate_slot(inspected,marked[inspected],entry) if marked[inspected]>=0 else -1
	chart.set_level(inspected,mini(state[0],Course.LEVELS))
	atlas.refresh(self)

func show_map(level:int)->void:
	get_window().content_scale_mode=Window.CONTENT_SCALE_MODE_DISABLED
	board_held=false;route_board.hide()
	driving=false;atlas.show();hud.hide();yard.hide()
	net.flush(true);inspect(level)

func show_drive()->void:
	get_window().content_scale_mode=Window.CONTENT_SCALE_MODE_CANVAS_ITEMS
	driving=true;atlas.hide();hud.show();yard.show();yard.snap=true
	refresh_drive()

func start_or_resume()->void:
	if modal.visible:return
	if connected_run:
		show_drive();return
	issued_flag=""
	show_modal("Port dispatch","Opening a session…","",Callable())
	net.begin()

func restart_game()->void:
	if modal.visible:return
	connected_run=false
	sim=RouteBook.new();state=sim.readout()
	marked.fill(-1);chart.detail=false
	last_gate_name="";msg_ticks=0
	help_ticks=110;help_locked=false;help_panel.show()
	inspect(0)
	start_or_resume()

func close_modal()->void:
	modal.hide();modal_action=Callable()
	copy_flag_button=null
	for c in modal.get_children():
		modal.remove_child(c);c.queue_free()

func modal_content(width:int,callback:Callable)->VBoxContainer:
	close_modal();modal.show();modal_action=callback
	var veil:=ColorRect.new();veil.color=Color("#12242adc");veil.mouse_filter=Control.MOUSE_FILTER_STOP
	modal.add_child(veil);veil.custom_minimum_size=get_viewport().get_visible_rect().size
	var paper:=panel(PAPER,28)
	paper.custom_minimum_size.x=mini(width,maxi(1,roundi(get_viewport().get_visible_rect().size.x)-24))
	modal.add_child(paper)
	var content:=column(12);paper.add_child(content)
	return content

func show_modal(heading:String,detail:String,action:String,callback:Callable)->VBoxContainer:
	var content:=modal_content(486,callback)
	content.add_child(txt("PORT MERIDIAN   /   DISPATCH",13,RUST,MONO))
	content.add_child(txt(heading,34,INK,BOLD))
	var desc:=txt(detail,19,INK);desc.custom_minimum_size.x=minf(420.0,maxf(1.0,get_viewport().get_visible_rect().size.x-80.0));desc.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART;content.add_child(desc)
	if not action.is_empty():content.add_child(button(action,callback,true))
	return content

func show_finish(flag:String)->void:
	var content:=modal_content(730,return_from_finish)
	var origin:="DISPATCH"
	if net.is_local() and flag.begins_with("Alphactf{practice_"):
		origin="PRACTICE DISPATCH"
	content.add_child(txt("PORT MERIDIAN   /   "+origin,14,RUST,MONO))
	content.add_child(txt("Manifest accepted",38,INK,BOLD))
	var pennant:=FinishPennant.new()
	pennant.name="FinishPennant"
	pennant.flag_text=flag
	content.add_child(pennant)
	content.add_child(txt("Dispatch verified all 16 road stamps and signal bearings.",19,INK))
	rule(content,Color("#b7beaf"))
	var actions:=row(12)
	content.add_child(actions)
	copy_flag_button=button("Copy flag",copy_finish_flag,true)
	copy_flag_button.custom_minimum_size=Vector2(160,44)
	copy_flag_button.tooltip_text="Copy the flag (C)"
	actions.add_child(copy_flag_button)
	var back:=button("Return to atlas",return_from_finish)
	back.custom_minimum_size=Vector2(160,44)
	actions.add_child(back)

func copy_finish_flag()->void:
	DisplayServer.clipboard_set(issued_flag)
	copy_flag_button.text="Copied"

func return_from_finish()->void:
	close_modal();connected_run=false;sim=RouteBook.new();state=sim.readout();show_map(0)

func _problem(message:String,expired:bool)->void:
	var retry:=func():
		show_modal("Port dispatch","Connecting…","",Callable())
		if expired:
			sim=RouteBook.new();state=sim.readout();connected_run=false;net.begin()
		else:net.retry()
	var content:=show_modal("Connection interrupted",message,"Start new session" if expired else "Retry",retry)
	content.add_child(button("Return to atlas",func():close_modal();connected_run=false;show_map(mini(state[0],Course.LEVELS-1));sim=RouteBook.new();state=sim.readout();inspect(inspected)))

func _receipt(audit:int,flag:String)->void:
	close_modal()
	if audit==4:
		issued_flag=flag;driving=false;yard.motor.stop()
		show_finish(flag)
	elif audit==3:
		note("Checkpoint rejected  ·  Repeat levels %02d–%02d"%[state[0]+1,state[0]+4])
	else:note("Checkpoint accepted  ·  %02d / 16 roads verified  ·  %s"%[state[0],last_split])

func note(message:String)->void:
	message_hud.text=message;msg_ticks=85

func refresh_drive()->void:
	var level:=mini(state[0],Course.LEVELS-1)
	yard.name_junctions(level,sim,state)
	yard.pose(state)
	var gate:=Course.nearest_exit(state)
	var hub:=Course.hub_of(state)
	var here:=Course.point(state)
	var committed:=state[Course.EXIT]>0
	var entry:=Course.entry_of(state)
	if not committed and marked[level]>=0:gate=sim.gate_slot(level,marked[level],entry)
	level_hud.text="%02d / 16    %s"%[level+1,GROUPS[level/2].to_upper()]
	next_hud.text=sim.exit_name(level,gate,entry)
	if committed:
		var road:=Course.link(hub,gate)
		var remaining:=road.remaining((here-Vector2(hub)*Course.SPACING).dot(road.axis))
		road_hint.text="%s  ·  %d m"%["Finish" if level==Course.LEVELS-1 else Course.VISTAS[road.theme],remaining]
	else:
		if marked[level]>=0:
			var mouth:=Vector2(hub)*Course.SPACING+Vector2(Course.NEIGHBORS[gate]).normalized()*34.0
			road_hint.text="Marked exit %02d   ·   %d m"%[gate+1,roundi(here.distance_to(mouth))]
		else:road_hint.text="Exit %02d   ·   %s"%[gate+1,"Entry road" if gate==entry else Course.layout(level).name]
	var plan:=Course.layout(level)
	var local:=here-Vector2(hub)*Course.SPACING
	var fork:=-1 if committed else Course.nearby_fork(plan,Vector3(local.x,state[Course.HEIGHT]*.01,local.y))
	route_board.visible=board_held and fork>=0
	if fork>=0:
		if route_board.visible:
			board_title.text=plan.name+"   /   Route board"
			var yaw:=state[Course.YAW]*TAU/16384.0
			for i in 8:
				board_rows[i].text="%s   %02d   %s"%[Course.sign_arrow(plan,fork,i,yaw),i+1,sim.exit_name(level,i,entry)]
		else:road_hint.text+="   ·   Hold E for signs"
	speed_hud.text="%d"%roundi(absf(state[Course.SPEED])*.72)
	gear_hud.text="R" if state[Course.SPEED]<0 else ("D" if state[Course.SPEED]>0 else "N")
	steering_hud.queue_redraw()
	radar.update_position(state,gate)

func _physics_process(_dt:float)->void:
	if not driving or modal.visible or not connected_run or net.has_failed() or net.at_checkpoint() or net.pending_count()>=96:return
	if msg_ticks>0:
		msg_ticks-=1
		if msg_ticks==0:message_hud.text=""
	var l:=Input.is_physical_key_pressed(KEY_A) or Input.is_physical_key_pressed(KEY_LEFT)
	var r:=Input.is_physical_key_pressed(KEY_D) or Input.is_physical_key_pressed(KEY_RIGHT)
	var w:=Input.is_physical_key_pressed(KEY_W) or Input.is_physical_key_pressed(KEY_UP)
	var hand:=Input.is_physical_key_pressed(KEY_SPACE)
	var b:=Input.is_physical_key_pressed(KEY_S) or Input.is_physical_key_pressed(KEY_DOWN) or hand
	w=w or hand
	if not (w or b or l or r) and state[Course.SPEED]==0 and state[Course.STEER]==0:
		if state[Course.EXIT]:leg_ticks+=1
		net.flush(true);return
	drive_tick(int(l)+2*int(r)+4*int(w)+8*int(b))

func drive_tick(keys:int)->void:
	if help_ticks>0 and state[Course.SPEED]!=0:
		help_ticks-=1
		help_panel.visible=help_ticks>0 or help_locked
	var before:=state[Course.LEVEL]
	var departure_entry:=Course.entry_of(state)
	var previous_exit:=state[Course.EXIT]
	var departure:=Course.hub_of(state)
	sim.advance(keys);state=sim.readout()
	if previous_exit==0 and state[Course.EXIT]>0:
		leg_ticks=0;clean_leg=true
		var bearing:=sim.observe_signal(yard.signal_position(state[Course.EXIT]-1),Course.ROTATION)
		if bearing>=0:
			note("Signal recorded   %+.1f°"%(wrapi(bearing,-1800,1800)*.1))
		else:
			note("Signal unreadable  ·  Reverse and cross again")
	if previous_exit>0 and state[Course.EXIT]==0 and state[Course.EVENT]==0:
		leg_ticks=0;clean_leg=true
		note("Back at the junction  ·  Choose an exit")
	elif previous_exit>0:
		leg_ticks+=1
		var road:=Course.link(departure,previous_exit-1)
		var local:=Course.point(state)-Vector2(departure)*Course.SPACING
		if absf(local.dot(road.side)-road.offset(local.dot(road.axis)))>4.05:clean_leg=false
	if state[Course.EVENT]>0:
		last_gate_name=sim.exit_name(before,state[Course.LAST_EXIT],departure_entry)
		completed_entries[before]=departure_entry
		if state[Course.LEVEL]<=before:
			for level in range(state[Course.LEVEL],before+1):completed_entries[level]=-1
		var stamp:=state[Course.STAMP]
		sim.record_crossing(net)
		last_split=("%.2f s"%(.05*leg_ticks))+("  ·  Clean drive" if clean_leg else "")
		note("%s   /   %s  ·  %s"%[last_gate_name,Course.stamp_text(stamp),last_split])
	net.enqueue(keys,state[Course.EVENT])
	refresh_drive()

func _input(e:InputEvent)->void:
	if not e is InputEventKey or e.echo:return
	if e.physical_keycode==KEY_E and driving and not modal.visible:
		board_held=e.pressed
		refresh_drive();get_viewport().set_input_as_handled();return
	if not e.pressed:return
	if modal.visible:
		if e.keycode==KEY_C and copy_flag_button:
			copy_finish_flag();get_viewport().set_input_as_handled()
		elif e.keycode in [KEY_ENTER,KEY_KP_ENTER] and modal_action.is_valid():
			if copy_flag_button and copy_flag_button.has_focus():copy_finish_flag()
			else:modal_action.call()
			get_viewport().set_input_as_handled()
		return
	if atlas.visible:
		var focus:=get_viewport().gui_get_focus_owner()
		if focus==chart and e.keycode in [KEY_LEFT,KEY_RIGHT,KEY_UP,KEY_DOWN,KEY_ENTER,KEY_KP_ENTER,KEY_SPACE]:
			return
		if focus is BaseButton and atlas.is_ancestor_of(focus) and e.keycode in [KEY_UP,KEY_DOWN,KEY_ENTER,KEY_KP_ENTER,KEY_SPACE]:
			return
		if e.keycode>=KEY_1 and e.keycode<=KEY_8:
			mark_exit(e.keycode-KEY_1);get_viewport().set_input_as_handled();return
		match e.keycode:
			KEY_LEFT,KEY_RIGHT:
				var step:=1 if e.keycode==KEY_RIGHT else -1
				if chart.detail:inspect(inspected+step)
				elif inspected<8:inspect(clampi(inspected+step,0,7))
				else:inspect(clampi(inspected-step,8,Course.LEVELS-1))
			KEY_UP:
				if inspected>=8:inspect(Course.LEVELS-1-inspected)
			KEY_DOWN:
				if inspected<8:inspect(Course.LEVELS-1-inspected)
			KEY_ENTER,KEY_KP_ENTER:
				if restart_button.has_focus():restart_game()
				else:start_or_resume()
			KEY_ESCAPE:
				if connected_run:show_drive()
				else:get_tree().quit()
			_:return
		get_viewport().set_input_as_handled()
	elif e.keycode==KEY_F1:
		help_locked=not help_panel.visible;help_ticks=0;help_panel.visible=help_locked
	elif e.keycode in [KEY_M,KEY_ESCAPE,KEY_TAB]:
		show_map(mini(state[0],Course.LEVELS-1));get_viewport().set_input_as_handled()
