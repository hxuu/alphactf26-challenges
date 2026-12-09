/*
 * Spot Check - CTF misc challenge (CS 1.6 / AMX Mod X)
 *
 * The plugin precaches itself, so every client downloads it on connect to
 * cstrike_downloads/addons/amxmodx/plugins/spotcheck.amxx.
 * Players reverse it to recover the conditions, then meet them in game.
 *
 * Conditions checked by say /flag:
 *   - alive, on the Terrorist team
 *   - within RADIUS units (2D) of the secret spot, and within Z_TOL in height
 *   - crouching
 *   - holding the Desert Eagle (raw weapon id 26)
 *   - facing the target yaw within YAW_TOL degrees
 *   - exactly $150 in game money
 *
 * The flag lives in a server cvar, never in the .amxx.
 */

#include <amxmodx>
#include <cstrike>
#include <fakemeta>

#define PLUGIN  "Spot Check"
#define VERSION "1.0"
#define AUTHOR  "chaelsoo"

#define K1 0x1F3A
#define K2 0x2C55

#define RADIUS     48
#define Z_TOL      40
#define YAW_TOL    15.0
#define REQ_WEAPON 26
#define REQ_TEAM   1
#define REQ_MONEY  150
#define COOLDOWN   2.0

// Fill these with the output of the encoder script (x, y, z each XOR K1)
new const g_enc[3] = { -6492, 5833, 8094 }

// Fill with encoder output: ((yaw + 180) * 7) XOR K2
new const g_yaw_enc = 11816

new g_pFlag
new Float:g_last[33]

public plugin_precache()
{
	// Clients download this exact file on connect
	precache_generic("addons/amxmodx/plugins/spotcheck.amxx")
}

public plugin_init()
{
	register_plugin(PLUGIN, VERSION, AUTHOR)

	g_pFlag = register_cvar("sc_flag", "CTF{change_me}", FCVAR_PROTECTED | FCVAR_SPONLY)

	register_clcmd("say /where", "cmd_where")
	register_clcmd("say_team /where", "cmd_where")
	register_clcmd("say /sc", "cmd_flag")
	register_clcmd("say_team /sc", "cmd_flag")

	set_task(10.0, "task_hint", _, _, _, "b")
}

public client_putinserver(id)
{
	g_last[id] = 0.0
}

public task_hint()
{
	client_print(0, print_chat, "Use /where to know your whereabouts.")
}

public cmd_where(id)
{
	new origin[3]
	get_user_origin(id, origin)

	new Float:angles[3]
	pev(id, pev_v_angle, angles)

	client_print(id, print_chat, "[Spot] X: %d  Y: %d  Z: %d  Yaw: %.1f", origin[0], origin[1], origin[2], angles[1])
	return PLUGIN_HANDLED
}

public cmd_flag(id)
{
	new Float:now = get_gametime()
	if (now - g_last[id] < COOLDOWN)
		return PLUGIN_HANDLED
	g_last[id] = now

	if (!check_all(id))
	{
		client_print(id, print_chat, "[Spot] Nothing happens.")
		return PLUGIN_HANDLED
	}

	new flag[128]
	get_pcvar_string(g_pFlag, flag, charsmax(flag))

	client_print(id, print_console, "[Spot] %s", flag)
	client_print(id, print_chat, "[Spot] Something happened. Check your console.")
	log_amx("%N solved Spot Check", id)

	return PLUGIN_HANDLED
}

bool:check_all(id)
{
	if (!is_user_alive(id))
		return false

	if (get_user_team(id) != REQ_TEAM)
		return false

	if (get_user_weapon(id) != REQ_WEAPON)
		return false

	if (cs_get_user_money(id) != REQ_MONEY)
		return false

	// Position
	new origin[3]
	get_user_origin(id, origin)

	new dx = origin[0] - (g_enc[0] ^ K1)
	new dy = origin[1] - (g_enc[1] ^ K1)
	new dz = origin[2] - (g_enc[2] ^ K1)

	if (dx * dx + dy * dy > RADIUS * RADIUS)
		return false

	if (abs(dz) > Z_TOL)
		return false

	// Facing
	new Float:angles[3]
	pev(id, pev_v_angle, angles)

	new Float:target = float((g_yaw_enc ^ K2) / 7) - 180.0
	new Float:diff = floatabs(angles[1] - target)
	if (diff > 180.0)
		diff = 360.0 - diff

	if (diff > YAW_TOL)
		return false

	return true
}
