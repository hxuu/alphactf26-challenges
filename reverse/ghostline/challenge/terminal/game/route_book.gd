extends FreightRecorder

const ROADS := [
	"Anchor Way", "Ballast Row", "Beacon Road", "Breakwater",
	"Buoy Street", "Cable Street", "Capstan Way", "Chandler Row",
	"Coal Wharf", "Compass Way", "Crane Lane", "Customs Road",
	"Derrick Row", "Dry Dock", "East Quay", "Fender Road",
	"Ferry Road", "Foundry Row", "Gantry Lane", "Grain Wharf",
	"Harbour Way", "Iron Wharf", "Keel Street", "Lantern Row",
	"Lock Road", "Mooring Lane", "North Quay", "Pilot Street",
	"Signal Road", "Tide Street", "Union Wharf", "Winch Lane",
]
const TIDE_MARKS := [6, 21, 25, 14, 16, 26, 20, 28, 27, 24, 6, 25, 13, 6, 17, 25]

static func road_for_terminal(number: int) -> String:
	if number < 1 or number > TIDE_MARKS.size():
		return ""
	var road_id: int = TIDE_MARKS[number - 1] ^ ((3 * number) & 31)
	return ROADS[road_id]

func exit_name(level: int, gate: int, entry := -1) -> String:
	var road := exit_road_id(level, gate, entry)
	return ROADS[road] if road >= 0 else ""

func advance(inputs: int) -> void:
	var road := move_car(inputs)
	if road >= 0:
		var number := readout()[0] + 1
		stamp_arrival(ROADS[road] == road_for_terminal(number))
