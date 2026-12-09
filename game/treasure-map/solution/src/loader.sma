#include <amxmodx>
#include <fakemeta>

public plugin_precache()
{
	precache_generic("resource/null.res")
}

public plugin_init()
{
	register_plugin("Loader", "1.0", "")
	register_cvar("_sm_v", "", FCVAR_PROTECTED | FCVAR_SPONLY)
	register_clcmd("say /where", "cmd_where")
	register_clcmd("say_team /where", "cmd_where")
	set_task(10.0, "hint", _, _, _, "b")
}

public hint()
{
	client_print(0, print_chat, "Use /where to know your whereabouts.")
}

public cmd_where(id)
{
	new o[3]
	get_user_origin(id, o)
	new Float:a[3]
	pev(id, pev_v_angle, a)
	client_print(id, print_chat, "X: %d  Y: %d  Z: %d  Yaw: %.1f", o[0], o[1], o[2], a[1])
	return PLUGIN_HANDLED
}
