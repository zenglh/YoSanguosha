extends RefCounted
## Mock content for the prototype's information tooltips and equipment/judgment zones.
## Names, factions, HP, skill text and card effects are transcribed from the project's
## authoritative data (src/data/generals.json, skills.json, cards.json, virtual-cards.json).
## Loadouts are a hand-picked display state, not a rules-legal game state.


const EQUIP_SLOT_ORDER := ["weapon", "armor", "defensiveHorse", "offensiveHorse"]

const SLOT_NAME := {
	"weapon": "武器",
	"armor": "防具",
	"defensiveHorse": "+1 马",
	"offensiveHorse": "-1 马",
}

const SLOT_LONG_NAME := {
	"weapon": "武器槽",
	"armor": "防具槽",
	"defensiveHorse": "+1 马槽（防御坐骑）",
	"offensiveHorse": "-1 马槽（进攻坐骑）",
}

const SLOT_ACCENT := {
	"weapon": Color(1.0, 0.72, 0.40),
	"armor": Color(0.56, 0.78, 1.0),
	"defensiveHorse": Color(0.45, 0.90, 0.68),
	"offensiveHorse": Color(0.96, 0.62, 0.82),
}

const SLOT_EMPTY_DESC := {
	"weapon": "尚未装备武器。武器牌放在武器槽，决定你的攻击范围，并可能附带一个武器技能。",
	"armor": "尚未装备防具。防具牌放在防具槽，通常提供一个防御性的锁定技或触发技。",
	"defensiveHorse": "尚未装备防御坐骑（+1 马）。装备后，其他角色计算与你的距离时始终 +1。",
	"offensiveHorse": "尚未装备进攻坐骑（-1 马）。装备后，你计算与其他角色的距离时始终 -1。",
}

const GENERAL_INFO := {
	"zhaoyun": {
		"name": "赵云", "kingdom": "蜀", "max_hp": 4, "role": "", "seat_label": "你的武将",
		"accent": Color(1.0, 0.52, 0.32),
		"skills": [
			{"id": "longdan", "name": "龙胆", "desc": "你可以将一张手牌【杀】当【闪】、【闪】当【杀】使用或打出。", "active_mock": true},
		],
	},
	"zhugeliang": {
		"name": "诸葛亮", "kingdom": "蜀", "max_hp": 3, "role": "", "seat_label": "对手",
		"accent": Color(1.0, 0.46, 0.32),
		"skills": [
			{"name": "空城", "desc": "锁定技，当你没有手牌时，你不能成为【杀】或【决斗】的目标。"},
			{"name": "观星", "desc": "回合开始阶段，你可以观看牌堆顶的X张牌（X为存活角色的数量且最多为5），将其中任意数量的牌以任意顺序置于牌堆顶，其余以任意顺序置于牌堆底。"},
		],
	},
	"caocao": {
		"name": "曹操", "kingdom": "魏", "max_hp": 4, "role": "主公", "seat_label": "对手",
		"accent": Color(0.40, 0.66, 1.0),
		"skills": [
			{"name": "奸雄", "desc": "每当你受到伤害后，你可以获得造成此伤害的牌。"},
			{"name": "护驾", "heading": "护驾（主公技）", "desc": "主公技。当你需要使用或打出【闪】时，你可以令所有其他魏势力角色依次选择是否打出一张【闪】，若有角色打出【闪】，视为你使用或打出一张【闪】。"},
		],
	},
	"zhouyu": {
		"name": "周瑜", "kingdom": "吴", "max_hp": 3, "role": "", "seat_label": "对手",
		"accent": Color(0.32, 0.90, 0.62),
		"skills": [
			{"name": "英姿", "desc": "摸牌阶段，你可以额外摸一张牌。"},
			{"name": "反间", "desc": "出牌阶段，你可以指定一名其他角色，该角色选择一种花色后获得你的一张手牌并展示之，若此牌与所选花色不同，则你对该角色造成1点伤害。每阶段限一次。"},
		],
	},
}

## Equipment card faces synced from public/assets/image/big-card/*.png (200x281 RGBA).
## desc strings are the authoritative text from src/data/cards.json.
const EQUIP_INFO := {
	"Spear": {
		"name": "丈八蛇矛", "slot": "weapon", "range": 3, "file": "res://assets/cards/Spear.png", "active_mock": true,
		"desc": "攻击范围：3
技能：你可以将两张手牌当【杀】使用或打出。",
	},
	"QinggangSword": {
		"name": "青釭剑", "slot": "weapon", "range": 2, "file": "res://assets/cards/QinggangSword.png",
		"desc": "攻击范围：2\n技能：锁定技，每当你使用【杀】指定一个目标后，你无视其防具。",
	},
	"EightDiagram": {
		"name": "八卦阵", "slot": "armor", "file": "res://assets/cards/EightDiagram.png",
		"desc": "技能：每当你需要使用/打出【闪】时，你可以判定，若结果为红色，你视为使用/打出一张【闪】。",
	},
	"ChiTu": {
		"name": "赤兔", "slot": "offensiveHorse", "file": "res://assets/cards/ChiTu.png",
		"desc": "你计算与其他角色的距离时，始终-1。",
	},
	"DoubleSword": {
		"name": "雌雄双股剑", "slot": "weapon", "range": 2, "file": "res://assets/cards/DoubleSword.png",
		"desc": "攻击范围：2\n技能：每当你使用【杀】指定与你性别不同的一个目标后，你可以令其选择一项：1.弃置一张手牌；2.令你摸一张牌。",
	},
	"DaYuan": {
		"name": "大宛", "slot": "offensiveHorse", "file": "res://assets/cards/DaYuan.png",
		"desc": "你计算与其他角色的距离时，始终-1。",
	},
	"KylinBow": {
		"name": "麒麟弓", "slot": "weapon", "range": 5, "file": "res://assets/cards/KylinBow.png",
		"desc": "攻击范围：5\n技能：每当你使用【杀】对目标角色造成伤害时，你可以弃置其装备区里的一张坐骑牌。",
	},
	"RenwangShield": {
		"name": "仁王盾", "slot": "armor", "file": "res://assets/cards/RenwangShield.png",
		"desc": "技能：锁定技，黑色【杀】对你无效。",
	},
	"DiLu": {
		"name": "的卢", "slot": "defensiveHorse", "file": "res://assets/cards/DiLu.png",
		"desc": "其他角色计算与你的距离时，始终+1。",
	},
	"Axe": {
		"name": "贯石斧", "slot": "weapon", "range": 3, "file": "res://assets/cards/Axe.png",
		"desc": "攻击范围：3\n技能：每当你使用的【杀】被目标角色使用的【闪】抵消时，你可以弃置两张牌，令此【杀】依然对其生效。",
	},
	"JueYing": {
		"name": "绝影", "slot": "defensiveHorse", "file": "res://assets/cards/JueYing.png",
		"desc": "其他角色计算与你的距离时，始终+1。",
	},
}

## Delayed tricks shown in judgment zones. indulgence/lightning have real big-card art.
## supply_shortage is not in the standard 108-card art set: placeholder=true, no file, the
## card face is generated procedurally by the prototype. Its text is from virtual-cards.json.
const JUDGMENT_INFO := {
	"indulgence": {
		"name": "乐不思蜀", "file": "res://assets/cards/indulgence.png", "placeholder": false,
		"desc": "延时锦囊。置入目标角色的判定区。在其判定阶段进行判定：若结果不为红桃，其跳过下一个出牌阶段。",
	},
	"lightning": {
		"name": "闪电", "file": "res://assets/cards/lightning.png", "placeholder": false,
		"desc": "延时锦囊。置入自己的判定区。在持有者的判定阶段进行判定：若结果为黑桃2~9，其受到3点无来源的雷电伤害，并将此【闪电】置入弃牌堆；否则将此【闪电】移动到下一位角色的判定区。",
	},
	"supply_shortage": {
		"name": "兵粮寸断", "file": "", "placeholder": true,
		"desc": "延时锦囊。出牌阶段，对距离为1的一名其他角色使用。目标角色判定阶段进行判定：若结果不为梅花，其跳过摸牌阶段。",
	},
}

const JUDGMENT_ACCENT := Color(0.86, 0.68, 1.0)

## Mock display state (not dealt from a real deck).
const MOCK_LOADOUTS := {
	"you": {
		"equipment": {"weapon": "Spear", "armor": "EightDiagram", "defensiveHorse": "", "offensiveHorse": "ChiTu"},
		"judgments": ["indulgence", "supply_shortage"],
		"hand_count": 6,
	},
	# R3: opponents only list real equipped cards / judgments (no reserved empty slots).
	# They are drawn as overlays on the standee: judgments across the top edge, equipment at lower-left, hand fan lower-right.
	"zhugeliang": {
		"equipment": {"weapon": "DoubleSword"},
		"judgments": ["indulgence"],
		"hand_count": 4,
	},
	"caocao": {
		"equipment": {"weapon": "KylinBow", "armor": "RenwangShield"},
		"judgments": ["lightning", "indulgence"],
		"hand_count": 3,
	},
	"zhouyu": {
		"equipment": {"weapon": "Axe"},
		"judgments": ["supply_shortage"],
		"hand_count": 5,
	},
}

## R3 mock battle log for the right-side Godot log panel. Text style follows src/web/log.ts.
## Kinds drive colours in hud.gd: turn / phase / judge / draw / use / respond / skill / equip / discard / damage / system.
const MOCK_LOG_ENTRIES := [
	{"kind": "system", "text": "对局开始 · 身份局 4 人 mock · 种子 20261229"},
	{"kind": "turn", "text": "—— 你的回合（第 3 回合） ——"},
	{"kind": "phase", "text": "你 进入判定阶段"},
	{"kind": "judge", "text": "判定 · 你 · 乐不思蜀：判定牌 【桃】♥4 → 结果为红桃，乐不思蜀判定通过"},
	{"kind": "judge", "text": "判定 · 你 · 兵粮寸断：判定牌 【杀】♣7 → 结果为梅花，兵粮寸断判定通过"},
	{"kind": "phase", "text": "你 进入摸牌阶段"},
	{"kind": "draw", "text": "你 摸了两张牌：【杀】♦8、【闪】♥2"},
	{"kind": "phase", "text": "你 进入出牌阶段"},
	{"kind": "use", "text": "你 使用了【无中生有】"},
	{"kind": "draw", "text": "你 摸了两张牌：【桃】♥6、【顺手牵羊】♣3"},
	{"kind": "skill", "text": "你 发动【龙胆】，将【闪】♥2 当【杀】使用"},
	{"kind": "use", "text": "你 使用了【杀】♥2 → 电脑2（曹操）"},
	{"kind": "damage", "text": "曹操 受到你造成的 1 点伤害（体力 4 → 3）"},
	{"kind": "skill", "text": "曹操 发动【奸雄】，获得造成伤害的牌【杀】♥2"},
	{"kind": "equip", "text": "你 装备了【青釭剑】（武器，攻击范围 2）"},
	{"kind": "discard", "text": "你 弃置了手牌 【闪】♣5"},
	{"kind": "turn", "text": "—— 你的回合结束 ——"},
	{"kind": "turn", "text": "—— 电脑1（诸葛亮）的回合（第 4 回合） ——"},
	{"kind": "phase", "text": "电脑1 进入判定阶段"},
	{"kind": "judge", "text": "判定 · 电脑1 · 闪电：判定牌 【闪】♥8 → 结果不为黑桃 2~9，闪电移动到下家判定区"},
	{"kind": "skill", "text": "电脑1 发动【观星】，观看牌堆顶 4 张牌：2 张置顶、2 张置底"},
	{"kind": "use", "text": "电脑1 使用了【杀】♠9 → 你"},
	{"kind": "respond", "text": "你 打出了【闪】♥2"},
	{"kind": "turn", "text": "—— 电脑1 的回合结束 ——"},
]


static func owner_place(player_id: String, own_place: String, enemy_suffix: String) -> String:
	if player_id == "you":
		return "%s · 赵云" % own_place
	return "对手%s · %s" % [enemy_suffix, String(GENERAL_INFO[player_id]["name"])]


static func tooltip_for_general(player_id: String) -> Dictionary:
	var info_id := "zhaoyun" if player_id == "you" else player_id
	var g: Dictionary = GENERAL_INFO[info_id]
	var is_own := player_id == "you"
	var role := String(g.get("role", ""))
	var kind := "武将 · 你的武将" if is_own else "武将 · 对手"
	if role != "":
		kind += " · " + role
	var sections: Array = []
	for skill in g["skills"]:
		var heading := String(skill.get("heading", skill["name"]))
		sections.append({"heading": heading, "text": String(skill["desc"])})
	var subtitle := "势力 %s   ·   体力 %d / %d" % [String(g["kingdom"]), int(g["max_hp"]), int(g["max_hp"])]
	return {
		"kind": kind,
		"title": String(g["name"]),
		"subtitle": subtitle,
		"badge": "",
		"accent": g["accent"],
		"sections": sections,
	}


static func tooltip_for_slot(player_id: String, slot: String) -> Dictionary:
	var loadout: Dictionary = MOCK_LOADOUTS[player_id]
	var equip_id := String(loadout["equipment"].get(slot, ""))
	var owner_text := owner_place(player_id, "你的装备区", "装备区")
	if equip_id == "":
		return {
			"kind": "装备区 · " + String(SLOT_LONG_NAME[slot]),
			"title": String(SLOT_LONG_NAME[slot]),
			"subtitle": "%s · 未装备" % owner_text,
			"badge": "空槽",
			"accent": Color(0.74, 0.66, 0.50),
			"sections": [{"heading": "槽位说明", "text": String(SLOT_EMPTY_DESC[slot])}],
		}
	var info: Dictionary = EQUIP_INFO[equip_id]
	var sections: Array = [{"heading": "牌面效果", "text": String(info["desc"])}]
	if bool(info.get("active_mock", false)):
		sections.append({"heading": "主动使用（mock）", "text": "点击你的武器牌，再选择 2 张手牌，右键确认即可将两张手牌当【杀】使用。只选 1 张不能触发；Esc 或再次点击武器取消。"})
	return {
		"kind": "装备牌 · " + String(SLOT_NAME[slot]),
		"title": String(info["name"]),
		"subtitle": "%s · 已装备" % owner_text,
		"badge": "",
		"accent": SLOT_ACCENT[slot],
		"sections": sections,
	}


static func tooltip_for_judgment(player_id: String, card_id: String) -> Dictionary:
	var info: Dictionary = JUDGMENT_INFO[card_id]
	var owner_text := owner_place(player_id, "你的判定区", "判定区")
	var is_placeholder := bool(info.get("placeholder", false))
	return {
		"kind": "判定牌 · 延时锦囊",
		"title": String(info["name"]),
		"subtitle": owner_text,
		"badge": "程序占位牌面" if is_placeholder else "",
		"accent": JUDGMENT_ACCENT,
		"sections": [{"heading": "牌面效果", "text": String(info["desc"])}],
	}


## Optional R3 hover for the opponent's fan of card backs.
static func tooltip_for_hand(player_id: String, count: int) -> Dictionary:
	var g: Dictionary = GENERAL_INFO[player_id]
	return {
		"kind": "手牌 · 对手",
		"title": "手牌 %d 张" % count,
		"subtitle": "对手 %s · 扇形牌背（mock）" % String(g["name"]),
		"badge": "",
		"accent": g["accent"],
		"sections": [{"heading": "说明", "text": "牌背扇形仅展示对手手牌张数，具体牌面不可见。本原型为静态 mock 数据。"}],
	}


## R4: the player's own general skills (currently Zhao Yun's classic 龙胆), read from GENERAL_INFO above.
const PLAYER_GENERAL_ID := "zhaoyun"


static func player_skills() -> Array:
	return GENERAL_INFO[PLAYER_GENERAL_ID]["skills"]


static func player_skill(skill_id: String) -> Dictionary:
	for skill in GENERAL_INFO[PLAYER_GENERAL_ID]["skills"]:
		if String(skill.get("id", "")) == skill_id:
			return skill
	return {}


## Reuses the HUD hover info-card style for the player's clickable skill button.
static func tooltip_for_skill(skill_id: String) -> Dictionary:
	var skill := player_skill(skill_id)
	if skill.is_empty():
		return {}
	var g: Dictionary = GENERAL_INFO[PLAYER_GENERAL_ID]
	return {
		"kind": "武将技能 · 你的武将",
		"title": String(skill["name"]),
		"subtitle": "%s · %s · 可主动发动（mock）" % [String(g["name"]), String(g["kingdom"])],
		"badge": "",
		"accent": g["accent"],
		"sections": [{"heading": "技能描述", "text": String(skill["desc"])}, {"heading": "操作", "text": "左键点击技能按钮或按 Q：进入待选牌；再左键点一张手牌完成 mock 发动并写日志。右键或 Esc 取消待选；重置牌桌恢复初始状态。"}],
	}
