extends SceneTree
const RouteBook:=preload("res://route_book.gd")
const Course:=preload("res://course.gd")
var failed:=false
var network_retries:=0
func check(ok:bool,why:String)->void:
	if not ok:
		printerr(why);failed=true
func _initialize()->void:call_deferred("exercise")
# Test driver follows the streets exposed to the atlas, using ordinary driving inputs.
var route_key:=Vector4i(-1,-1,-1,-1)
var waypoints:=PackedVector3Array()
var cursor:=0
var backing:=false

func street_graph(plan:Dictionary)->AStar3D:
	var graph:=AStar3D.new()
	var points:PackedVector3Array=plan.points
	for i in points.size():graph.add_point(i,points[i])
	for i in range(0,plan.edges.size(),2):graph.connect_points(plan.edges[i],plan.edges[i+1])
	return graph

func inputs_for(s:PackedInt32Array,gate:int,follow_lane:=false)->int:
	var hub:=Course.hub_of(s)
	var p:=Course.point(s)-Vector2(hub)*Course.SPACING
	var axis:=Vector2(Course.NEIGHBORS[gate]).normalized()
	var yaw:=s[Course.YAW]*TAU/16384.0
	var target:Vector2
	var pace:=42
	if s[Course.EXIT]:
		var length:=Vector2(Course.NEIGHBORS[gate]).length()*Course.SPACING
		target=Course.link(hub,gate).point(minf(length,maxf(0,p.dot(axis))+9))
		pace=80 if length-p.dot(axis)>46 else 30
	else:
		var key:=Vector4i(s[Course.LEVEL],hub.x,hub.y,gate)
		if route_key!=key:
			route_key=key
			var entry:=(s[Course.LAST_EXIT]+4)%8
			waypoints=street_graph(Course.layout(s[Course.LEVEL])).get_point_path(entry,gate)
			waypoints.append(Vector3(axis.x*52,0,axis.y*52))
			cursor=1
			backing=false
		var waypoint:=waypoints[cursor]
		target=Vector2(waypoint.x,waypoint.z)
		var reach:=3.6 if follow_lane else 4.4
		if p.distance_to(target)<reach and cursor+1<waypoints.size():
			cursor+=1;waypoint=waypoints[cursor];target=Vector2(waypoint.x,waypoint.z)
		if follow_lane:
			var start:=Vector2(waypoints[cursor-1].x,waypoints[cursor-1].z)
			var line:=start.direction_to(target)
			target=start+line*clampf((p-start).dot(line)+5.0,0,start.distance_to(target))
		pace=24 if follow_lane else 33
	var error:=angle_difference(yaw,atan2(target.x-p.x,target.y-p.y))
	if absf(error)>2.07:backing=true
	elif absf(error)<1.35:backing=false
	if backing:
		error=-angle_difference(yaw+PI,atan2(target.x-p.x,target.y-p.y))
		pace=-23
	var gas:=4 if s[Course.SPEED]<pace else 0
	if backing or s[Course.SPEED]>pace+5:gas=8
	return gas | (1 if error>.045 else 2 if error<-.045 else 0)

func named_exit(recorder:RouteBook,level:int,entry:int,road_name:String)->int:
	for gate in 8:
		if recorder.exit_name(level,gate,entry)==road_name:return gate
	return -1

func drive_to_exit(roads:PackedStringArray,target_level:int,target_gate:int,follow_lane:bool)->bool:
	var recorder:=RouteBook.new()
	recorder.start_session(123)
	var state:=recorder.readout()
	route_key=Vector4i(-1,-1,-1,-1)
	backing=false
	var ticks_here:=0
	var gate:=-1
	while ticks_here<3000:
		var level:=state[Course.LEVEL]
		if ticks_here==0:
			var entry:=(state[Course.LAST_EXIT]+4)%8
			gate=target_gate if level==target_level else named_exit(recorder,level,entry,roads[level])
			if gate<0 or (level<target_level and gate==entry):return false
		recorder.advance(inputs_for(state,gate,follow_lane and level==target_level))
		state=recorder.readout()
		ticks_here+=1
		if state[Course.EVENT]:
			if level==target_level:return state[Course.LAST_EXIT]==target_gate
			if state[Course.LEVEL]!=level+1:return false
			ticks_here=0
	return false

func check_handling()->void:
	var left:=RouteBook.new()
	var right:=RouteBook.new()
	for i in 18:left.advance(5);right.advance(6)
	var a:=left.readout();var b:=right.readout()
	check(a[Course.YAW]>0 and a[Course.YAW]<8192 and b[Course.YAW]>8192,"Steering must turn the car in both directions")
	check(Course.point(a).distance_to(Course.point(b))>1.5,"Steering inputs did not change the driven line")
	var backing:=RouteBook.new()
	for i in 10:backing.advance(8)
	check(backing.readout()[Course.SPEED]<0,"S must reverse from rest")
	for i in 8:backing.advance(12)
	check(backing.readout()[Course.SPEED]==0,"Space must stop the car")

func check_connectors()->void:
	var themes:={}
	for hub:Vector2i in [Vector2i.ZERO,Vector2i(-3,2)]:
		for gate in 8:
			var road:=Course.link(hub,gate)
			var step:=Vector2i(Course.NEIGHBORS[gate])
			var reverse:=Course.link(hub+step,(gate+4)%8)
			if hub==Vector2i.ZERO:themes[road.theme]=true
			check(road.profile==reverse.profile,"Scenery changed in the reverse direction")
			check(absf(road.offset(39.5))<.001,"A bend moved the exit signal boundary")
			var max_bend:=0.0
			for knot in road.knots:
				var back:=reverse.point(road.length-knot.y)+Vector2(step)*Course.SPACING
				check(road.point(knot.y).distance_to(back)<.002,"The return road missed its pavement")
				check(absf(road.elevation(knot.y)-reverse.elevation(road.length-knot.y))<.002,"The return road changed deck height")
				max_bend=maxf(max_bend,absf(knot.x))
			check(max_bend>8,"Road has no driveable bend")
	check(themes.size()==8,"The eight first exits should lead to distinct scenery")

func check_sign_faces(rig:Node3D)->void:
	for gate in 8:
		var normals:Array[Vector3]=[]
		for label:Label3D in rig.get_child(gate).get_children():
			if label.has_meta("road"):normals.append(label.global_basis.z.normalized())
		for angle in 24:
			var direction:=Vector3(sin(angle*TAU/24),0,cos(angle*TAU/24))
			var best:=-1.0
			for normal in normals:best=maxf(best,normal.dot(direction))
			check(best>=.49,"Exit %d has an edge-on approach with no readable road name"%(gate+1))

func check_sign_names(rig:Node3D,recorder:RouteBook,level:int,entry:int)->void:
	for gate in 8:
		var expected:=recorder.exit_name(level,gate,entry)
		for label:Label3D in rig.get_child(gate).get_children():
			if label.has_meta("road"):
				check(label.text==expected,"Level %02d exit %02d sign shows %s, expected %s"%[level+1,gate+1,label.text,expected])

func check_restart(game,first_gate:int)->void:
	game.drive_button.pressed.emit()
	var deadline:=Time.get_ticks_msec()+10000
	while not game.connected_run and not game.net.has_failed() and Time.get_ticks_msec()<deadline:
		await process_frame
	check(game.connected_run,"Could not open the run to be restarted")
	if not game.connected_run:return
	var old_session:int=game.net.session_number()
	for i in 2000:
		game.drive_tick(inputs_for(game.state,first_gate))
		if game.state[Course.LEVEL]==1:break
	check(game.net.crossing_count()==1 and game.net.busy(),"Expected a stamped road and an outstanding drive request")
	game.show_map(1);game.mark_exit(4)
	game.restart_button.pressed.emit()
	while not game.connected_run and not game.net.has_failed() and Time.get_ticks_msec()<deadline:
		await process_frame
	check(game.driving and game.connected_run and game.net.session_number()!=old_session,"Restart must enter a new driving session")
	check(game.state[Course.LEVEL]==0 and game.state[Course.SPEED]==0,"Restart must put the car at the start of level 01")
	check(game.net.acknowledged_ticks()==0 and game.net.crossing_count()==0 and game.net.pending_count()==0,"Restart retained previous driving records")
	check(game.marked.count(-1)==16 and game.inspected==0 and not game.chart.detail,"Restart must clear the atlas")
	var sign_key:=InputEventKey.new();sign_key.physical_keycode=KEY_E;sign_key.pressed=true
	game._input(sign_key)
	check(game.route_board.visible and game.board_rows.size()==8,"The first fork must have a readable route board")
	sign_key.pressed=false;game._input(sign_key)
	check(not game.route_board.visible,"Releasing E must close the route board")

func exercise()->void:
	check_handling()
	check_connectors()
	var game=load("res://port.tscn").instantiate()
	root.add_child(game)
	# The headless display otherwise reports only the game's minimum window size.
	root.mode=Window.MODE_WINDOWED
	root.size=Vector2i(1280,720)
	game.set_physics_process(false)
	for layout_frame in 4:await process_frame
	check(game.modal.find_child("FinishPennant",true,false)==null,"A new run already has a finish pennant")
	game.net.receipt.connect(func(audit:int,_flag:String):
		if audit!=4:check(game.modal.find_child("FinishPennant",true,false)==null,"An intermediate checkpoint displayed the finish pennant"))
	var probe:=RouteBook.new()
	probe.start_session(1)
	var lamp:=probe.beacon_offset(0,0)
	probe.start_session(2)
	check(lamp!=probe.beacon_offset(0,0),"Distinct seeds must move the signal")
	probe.start_session(1)
	check(lamp==probe.beacon_offset(0,0),"A seed must reproduce its signal")
	game.yard.name_junctions(0,probe)
	var at_gate:=probe.readout()
	while not at_gate[Course.EXIT]:
		probe.advance(inputs_for(at_gate,0))
		at_gate=probe.readout()
	var mast:Vector3=game.yard.signal_position(0)
	var valid:=probe.observe_signal(mast,Course.ROTATION)
	check(valid>=0,"The native recorder rejected the seeded signal mast")
	check(probe.observe_signal(mast+Vector3(5,0,-4),Course.ROTATION)==-1,"A misplaced signal passed native angle validation")
	check(probe.observe_signal(mast,Course.ROTATION)==valid,"A repeat observation changed the bearing")
	var expected:=OS.get_environment("GHOSTLINE_TEST_ROADS").split(",")
	var roads:=PackedStringArray()
	check(RouteBook.road_for_terminal(0)=="" and RouteBook.road_for_terminal(17)=="","Invalid terminal yielded a road")
	for number in range(1,17):roads.append(RouteBook.road_for_terminal(number))
	check(roads==expected,"GDScript itinerary differs from the dispatch scorer")
	check_sign_faces(game.yard.sign_rig)
	for level in 16:
		for gate in 8:
			var reached:=drive_to_exit(roads,level,gate,false) or drive_to_exit(roads,level,gate,true)
			check(reached,"Could not drive level %02d exit %02d"%[level+1,gate+1])
	route_key=Vector4i(-1,-1,-1,-1)
	backing=false
	var shapes:={}
	for level in 16:
		var plan:=Course.layout(level)
		var graph:=street_graph(plan)
		check(not shapes.has(plan.kind),"A junction shape was reused")
		shapes[plan.kind]=true
		check(not plan.forks.is_empty(),"Missing decision point in "+str(plan.name))
		for fork:int in plan.forks:
			check(Course.nearby_fork(plan,plan.points[fork])==fork,"Painted sign has no matching route board")
			for exit in 8:
				check(not Course.sign_arrow(plan,fork,exit,0.0).is_empty(),"Missing direction to exit")
		for entry in 8:
			for exit in 8:
				check(not graph.get_id_path(entry,exit).is_empty(),"Unreachable exit on "+str(plan.name))
		game.inspect(level)
		var names:={}
		for label in game.road_rows:names[label.text]=true
		check(names.size()==8,"Duplicate exit at level %d"%level)
	check(game.chart.nodes.size()==16,"Map must show every level")
	game.chart.selected.emit(15)
	game.exit_buttons[3].pressed.emit()
	check(game.marked[15]==3 and game.marked[0]==-1,"An exit mark belongs to its inspected level")
	game.chart.exit_selected.emit(3)
	check(game.marked[15]==-1,"Map must clear a selected exit")
	for i in 8:
		var label:Rect2=game.chart.exit_label_rect(i)
		check(game.chart.junction_hit(label.get_center())==i,"Clicking a road name must identify its own exit")
	check(game.chart.junction_hit(Vector2(10,10))==-1,"Clicking empty map space must leave the mark alone")
	check(game.chart.detail and game.inspected==15 and game.state[0]==0,"Map inspection advanced the run")
	game.net.problem.connect(func(message:String,expired:bool):
		if expired or network_retries>=2 or not message.contains("503"):
			check(false,"Unexpected dispatch error: "+message)
			return
		network_retries+=1
		game.modal_action.call_deferred())
	var first_gate:=named_exit(game.sim,0,4,roads[0])
	await check_restart(game,first_gate)
	game.show_map(0);game.mark_exit(first_gate);game.start_or_resume()
	route_key=Vector4i(-1,-1,-1,-1)
	backing=false
	var rejected:=false
	var leg_ticks:=0
	var gate:=-1
	var deadline:=Time.get_ticks_msec()+115000
	while game.issued_flag.is_empty() and not failed and Time.get_ticks_msec()<deadline:
		await process_frame
		if game.net.has_failed():continue
		if not game.connected_run or game.net.at_checkpoint() or game.net.pending_count()>64:continue
		for i in 12:
			if game.net.at_checkpoint():break
			var state:PackedInt32Array=game.state
			leg_ticks+=1
			if leg_ticks>3600:
				check(false,"Test drive stalled at level %d, exit %d, position %s, waypoint %d, reverse %s"%[state[0]+1,state[Course.EXIT],Course.point(state)-Vector2(Course.hub_of(state))*Course.SPACING,cursor,backing])
				break
			var level:=state[0]
			if level>=16:break
			if leg_ticks==1:
				var entry:=(state[Course.LAST_EXIT]+4)%8
				gate=named_exit(game.sim,level,entry,roads[level])
				check(gate>=0 and gate!=entry,"Correct signed road points back to the entry at level %02d"%(level+1))
				if failed:break
				game.inspect(level)
				check(game.road_rows[gate].text==roads[level],"Atlas and driving directions disagree")
				if level==0:
					check(game.chart.marked==gate and game.next_hud.text==roads[0],"Saved road mark did not follow its name on the retry")
					if rejected:check(gate!=first_gate,"Retry did not move the marked road away from the new entry")
				check_sign_names(game.yard.sign_rig,game.sim,level,entry)
				# Reject the first sector and approach its retry through the old winning exit.
				if not rejected and level==2:gate=(gate+1)%8
				if not rejected and level==3:gate=(first_gate+4)%8
			var before:=Course.position_of(state)
			game.drive_tick(inputs_for(state,gate,true))
			check(before.distance_to(Course.position_of(game.state))<=1.06,"Level %02d exit %02d jumped from %s to %s (previous connector %d, speed %d)"%[level+1,gate+1,before,Course.position_of(game.state),state[Course.EXIT],state[Course.SPEED]])
			if game.state[Course.EXIT]:
				if state[Course.EXIT]==0 and level+1<Course.LEVELS:
					check_sign_names(game.yard.arrival_rig,game.sim,level+1,(gate+4)%8)
				if level==Course.LEVELS-1:check(game.yard.finish_gate.visible,"Final approach needs its finish gate")
				var road:=Course.link(Course.hub_of(game.state),gate)
				var local:=Course.point(game.state)-Vector2(Course.hub_of(game.state))*Course.SPACING
				check(absf(local.dot(road.side)-road.offset(local.dot(road.axis)))<=4.58,"Rendered road and driven road diverged")
			check(game.yard.harbour.terminals.size()<=3,"An unrelated junction was repeated in the scenery")
			if game.state[Course.EVENT]:
				leg_ticks=0
				check(game.last_gate_name==game.sim.exit_name(level,gate,(state[Course.LAST_EXIT]+4)%8),"Arrival credited a different road from the sign")
				check(game.state[Course.SPEED]!=0,"Road finish reset the car’s speed")
				check(Course.hub_of(game.state)==Course.hub_of(state)+Vector2i(Course.NEIGHBORS[gate]),"Exit must arrive at the adjoining junction")
			if game.state[10]==3:
				check(not rejected and game.state[0]==0,"Unexpected rejection")
				rejected=true
	check(rejected,"Wrong sector was accepted")
	check(network_retries==2,"Missing a drive or finish retry")
	var expected_flag:=OS.get_environment("GHOSTLINE_TEST_FLAG")
	check(game.issued_flag==expected_flag,"Missing server receipt")
	check(game.net.crossing_count()==16,"Retry must replace the rejected sector's samples")
	var pennant:Control=game.modal.find_child("FinishPennant",true,false)
	check(pennant!=null and pennant.is_visible_in_tree() and pennant.get("flag_text")==expected_flag,"The victory pennant must display the exact server receipt")
	var confirm:=InputEventKey.new();confirm.keycode=KEY_ENTER;confirm.pressed=true
	game._input(confirm)
	check(game.atlas.visible and not game.modal.visible and game.modal.find_child("FinishPennant",true,false)==null,"Returning to the atlas must dismiss the pennant")
	if not failed:print("Godot export verified the atlas restart, all 128 driveable exits, 16 seeded signal crossings, a sector retry and the finish pennant with its server receipt.")
	quit(1 if failed else 0)
