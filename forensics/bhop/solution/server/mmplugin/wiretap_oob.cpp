/*
 * de_wiretap - Metamod-R plugin for ReHLDS: part 2 and the transport of part 3.
 * Author-side source, NOT for players.
 *
 * Part 3: registers the user message "AdminChat" and, when the AMXX plugin runs the server
 * command "wiretap_admin_line <sender slot>", sends every player
 *   AdminChat: byte sender, string "admin_2", string "Third part of the flag : ..."
 * The CS client has no handler for AdminChat, so nothing is drawn. It is sent from here
 * because AMXX refuses to send messages it did not see being registered.
 *
 * Part 2 (out-of-band leak):
 * Every 3 seconds, every connected player receives a connectionless packet
 * (0xFFFFFFFF header, then 0x00) carrying part 2: "Second part of the flag : _4R3_4_KZ". Connectionless packets are NOT munged,
 * so the text is readable in Wireshark. It is sent through the engine's own socket
 * (ReHLDS NET_SendPacket), so it leaves from the game port (27015) and passes
 * home-router NAT like normal game traffic. The game client silently ignores it.
 */
#include <string.h>
#include <stdlib.h>
#include <extdll.h>
#include <meta_api.h>
#include <rehlds_api.h>
#include "interface.h"

enginefuncs_t   g_engfuncs;
globalvars_t   *gpGlobals;
meta_globals_t *gpMetaGlobals;
gamedll_funcs_t *gpGamedllFuncs;
mutil_funcs_t  *gpMetaUtilFuncs;

static const RehldsFuncs_t *g_rehldsFuncs;
static IRehldsServerStatic *g_rehldsSvs;
static float g_nextLeak;

static const float LEAK_INTERVAL = 3.0f;
// Payload = only part 2. The 0x00 right after the header keeps the client from
// parsing it as a known connectionless command ('A' would be S2C_CHALLENGE).
static const char LEAK[] = "\xFF\xFF\xFF\xFF\x00" "Second part of the flag : _4R3_4_KZ";

static const char PART3_LINE[] = "Third part of the flag : _Pl4y3r_0r_M4yB3_Bh0P!?!?!?_Pl4yer!}";
static int g_msgAdminChat;

static void SendAdminLine()
{
	if (!g_msgAdminChat || g_engfuncs.pfnCmd_Argc() < 2)
		return;
	int sender = atoi(g_engfuncs.pfnCmd_Argv(1));

	for (int i = 0; i < g_rehldsSvs->GetMaxClients(); i++) {
		IGameClient *cl = g_rehldsSvs->GetClient(i);
		if (!cl || !cl->IsActive() || cl->IsFakeClient())
			continue;
		g_engfuncs.pfnMessageBegin(MSG_ONE, g_msgAdminChat, NULL, cl->GetEdict()); // reliable
		g_engfuncs.pfnWriteByte(sender);
		g_engfuncs.pfnWriteString("admin_2");
		g_engfuncs.pfnWriteString(PART3_LINE);
		g_engfuncs.pfnMessageEnd();
	}
}

static void ServerActivate_Post(edict_t *, int, int)
{
	// returns the existing id if it is already registered (map change)
	g_msgAdminChat = g_engfuncs.pfnRegUserMsg("AdminChat", -1);
	RETURN_META(MRES_IGNORED);
}

plugin_info_t Plugin_info = {
	META_INTERFACE_VERSION, "wiretap_oob", "1.0", __DATE__, "AlphaCTF", "", "WIRETAP",
	PT_STARTUP, PT_NEVER,
};

C_DLLEXPORT void WINAPI GiveFnptrsToDll(enginefuncs_t *pengfuncsFromEngine, globalvars_t *pGlobals)
{
	memcpy(&g_engfuncs, pengfuncsFromEngine, sizeof(enginefuncs_t));
	gpGlobals = pGlobals;
}

C_DLLEXPORT int Meta_Query(char *, plugin_info_t **plinfo, mutil_funcs_t *pMetaUtilFuncs)
{
	*plinfo = &Plugin_info;
	gpMetaUtilFuncs = pMetaUtilFuncs;
	return TRUE;
}

static void StartFrame_Post()
{
	// gpGlobals->time restarts at 0 on every map change
	if (g_nextLeak - gpGlobals->time > LEAK_INTERVAL)
		g_nextLeak = 0.0f;

	if (gpGlobals->time >= g_nextLeak) {
		g_nextLeak = gpGlobals->time + LEAK_INTERVAL;

		for (int i = 0; i < g_rehldsSvs->GetMaxClients(); i++) {
			IGameClient *cl = g_rehldsSvs->GetClient(i);
			if (!cl || !cl->IsConnected() || cl->IsFakeClient())
				continue;
			const netadr_t *adr = cl->GetNetChan()->GetRemoteAdr();
			if (adr->type != NA_IP)
				continue;
			g_rehldsFuncs->NET_SendPacket(sizeof(LEAK) - 1, (void *)LEAK, *adr);
		}
	}
	RETURN_META(MRES_IGNORED);
}

static DLL_FUNCTIONS g_dllFuncsPost;

C_DLLEXPORT int GetEntityAPI2_Post(DLL_FUNCTIONS *pFunctionTable, int *interfaceVersion)
{
	if (!pFunctionTable || *interfaceVersion != INTERFACE_VERSION)
		return FALSE;
	memset(&g_dllFuncsPost, 0, sizeof(g_dllFuncsPost));
	g_dllFuncsPost.pfnStartFrame = StartFrame_Post;
	g_dllFuncsPost.pfnServerActivate = ServerActivate_Post;
	memcpy(pFunctionTable, &g_dllFuncsPost, sizeof(DLL_FUNCTIONS));
	return TRUE;
}

static bool InitRehldsApi()
{
	CSysModule *engine = Sys_GetModuleHandle("engine_i486.so");
	CreateInterfaceFn factory = engine ? Sys_GetFactory(engine) : nullptr;
	if (!factory)
		return false;

	int ret = 0;
	IRehldsApi *api = (IRehldsApi *)factory(VREHLDS_HLDS_API_VERSION, &ret);
	if (!api || api->GetMajorVersion() != REHLDS_API_VERSION_MAJOR || api->GetMinorVersion() < REHLDS_API_VERSION_MINOR)
		return false;

	g_rehldsFuncs = api->GetFuncs();
	g_rehldsSvs = api->GetServerStatic();
	return true;
}

C_DLLEXPORT int Meta_Attach(PLUG_LOADTIME, META_FUNCTIONS *pFunctionTable, meta_globals_t *pMGlobals, gamedll_funcs_t *pGamedllFuncs)
{
	gpMetaGlobals = pMGlobals;
	gpGamedllFuncs = pGamedllFuncs;

	if (!InitRehldsApi()) {
		gpMetaUtilFuncs->pfnLogError(&Plugin_info, "ReHLDS API not available, wiretap_oob disabled");
		return FALSE;
	}

	static META_FUNCTIONS table;
	memset(&table, 0, sizeof(table));
	table.pfnGetEntityAPI2_Post = GetEntityAPI2_Post;
	memcpy(pFunctionTable, &table, sizeof(META_FUNCTIONS));
	g_engfuncs.pfnAddServerCommand((char *)"wiretap_admin_line", SendAdminLine);
	gpMetaUtilFuncs->pfnLogConsole(&Plugin_info, "[wiretap_oob] leaking part 2 every %.0f s", LEAK_INTERVAL);
	return TRUE;
}

C_DLLEXPORT int Meta_Detach(PLUG_LOADTIME, PL_UNLOAD_REASON)
{
	return TRUE;
}
