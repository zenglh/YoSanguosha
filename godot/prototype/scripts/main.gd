extends Node3D
## Isolated Godot 4.8 2.5D card-table prototype.
##
## Renders a 3D table (felt, lacquer, brass, lights, glow, DOF, standees) with real 2D card art
## and a crisp 2D HUD on a CanvasLayer. State is mock data only: no rules, no networking.
##
## User args after `--`:
##   --shot=res://screenshots/table.png   save one viewport capture after --shot-delay seconds, then quit
##   --demo=default|hover|select|flip|play|layout2|layout3|logpanel
##   --demo=tooltip:<target-key>          deterministic hover-info pose, e.g. tooltip:general:caocao, tooltip:hand:caocao:0
##   --demo=tooltip:skill:<skill-id>      hover the player's skill button (e.g. tooltip:skill:longdan)
##   --demo=skill_armed|skill_used        R4 skill button before/after mock activation
##   --selftest                           run built-in checks (hand / zones / tooltip data / play confirm) and quit

const Card3D := preload("res://scripts/card3d.gd")
const Seat3D := preload("res://scripts/seat3d.gd")
const Hud := preload("res://scripts/hud.gd")
const MockData := preload("res://scripts/mock_data.gd")
const FELT_SHADER := preload("res://shaders/felt_mat.gdshader")
const HALO_SHADER := preload("res://shaders/card_halo.gdshader")
const ZONE_PLATE_SHADER := preload("res://shaders/zone_plate.gdshader")

# ── Layout constants ────────────────────────────────────────────────────────
const TABLE_W := 13.0
const TABLE_D := 8.4
## R3: zoom out ~1.33x and pan so the whole 3D table lives in the left 1228px beside the log panel.
const CAM_BASE_POS := Vector3(1.98, 8.237, 11.837)
const CAM_TARGET := Vector3(1.98, 0.97, 0.25)
const CAM_FOV := 38.0
const HAND_ANCHOR := Vector3(0.0, 0.92, 3.08)
const PLAY_ZONE_Z := -0.42
const PLAY_CARD_ID := "duel"
const DECK_POS := Vector3(4.28, 0.006, -0.52)

# ── Own seat, equipment / judgment trays, confirm-play animation ─────────────
## R3: directly in the bottom-left corner, bottom aligned with the card fan, clear of the hand.
const OWN_SEAT := {"id": "zhaoyun", "title": "赵云 · 蜀 · 你", "accent": Color(1.0, 0.52, 0.32), "pos": Vector3(-4.0, 0.0, 2.7), "scale": 0.62, "phase": 0.8}

## Parent origins are in world space; children use local coordinates facing the camera.
const OWN_EQUIP_TRAY_ORIGIN := Vector3(4.08, 0.45, 2.56)
const OWN_JUDGMENT_TRAY_ORIGIN := Vector3(4.86, 0.985, 1.68)
const TRAY_TILT_DEG := -13.0
const OWN_EQUIP_SCALE := 0.44
const OWN_EQUIP_SPACING := 0.55
const OWN_EQUIP_CARD_Y := -0.14
const OWN_EQUIP_CARD_Z := 0.055
const OWN_JUDGMENT_SCALE := 0.44
## R4 clarification: judgment cards are TAPPED (rotated 90 deg about their normal) so the long edge is horizontal,
## then laid side-by-side on the tray with a clear gap. Rotated footprint width = CARD_HEIGHT * scale = 1.405*0.44 = 0.6182;
## center spacing 0.80 leaves gap 0.1818 local. The tray plate below is widened to 1.62 so both tapped cards fit inside.
const JUDGMENT_TAP_ROLL_DEG := -90.0
const OWN_JUDGMENT_SPACING := 0.80

## R3: opponent cards are overlays on the standee itself (seat-root local coordinates).
## No racks, plates or reserved empty slots for opponents: only actual equipped cards / judgments exist.
## R4 clarification: judgments are tapped 90 deg (long edge horizontal), laid flat in one row over the top edge:
## same y/z, same -90 deg roll, no fan/overlap. Rotated footprint width = 1.405*0.58 = 0.8149 local;
## center spacing 1.02 leaves gap 0.2051. Two tapped cards span +/-0.917 local, inside the portrait width +/-0.94.
const OPP_JUDGE_SCALE := 0.58
const OPP_JUDGE_SPACING := 1.02
const OPP_JUDGE_BASE_Y := 2.68
const OPP_JUDGE_Z := 0.205
const OPP_EQUIP_SCALE := 0.58
const OPP_EQUIP_SPACING := 0.40
const OPP_EQUIP_STEP_DEG := 9.0
const OPP_EQUIP_SAG := 0.02
const OPP_EQUIP_BASE_X := -0.55
const OPP_EQUIP_BASE_Y := 0.50
const OPP_EQUIP_Z := 0.205
const OPP_EQUIP_Z_STEP := 0.012
const OPP_EQUIP_SINGLE_ROLL_DEG := -3.0
const OPP_HAND_SCALE := 0.46
const OPP_HAND_SPACING := 0.27
const OPP_HAND_STEP_DEG := 10.0
const OPP_HAND_SAG := 0.025
const OPP_HAND_BASE_X := 0.58
const OPP_HAND_BASE_Y := 0.42
const OPP_HAND_Z := 0.22
const OPP_HAND_Z_STEP := 0.012
const OPPONENT_IDS := ["zhugeliang", "caocao", "zhouyu"]
const PLATE_FILL_EQUIP := Color(0.028, 0.046, 0.068, 0.80)
const PLATE_FILL_JUDGMENT := Color(0.038, 0.040, 0.082, 0.80)
const PLATE_BORDER_EQUIP := Color(0.88, 0.72, 0.44, 0.60)
const PLATE_BORDER_JUDGMENT := Color(0.76, 0.64, 0.96, 0.58)

const PLAY_FLIGHT_TIME := 0.58
const PLAY_RESET_SECONDS := 3.0
const PLAY_FLIGHT_ARC := 0.95
const PLAY_FLIGHT_Z_ARC := 0.25
const PLAY_TARGET_POS := Vector3(0.0, 1.08, PLAY_ZONE_Z + 0.08)
const PLAY_TARGET_SCALE := 1.42
const PLAY_TARGET_PITCH_DEG := -14.0
const PLAY_DISPLAY_GLOW := 0.64
const WEAPON_ACTIVE_ID := "Spear"
const WEAPON_TARGET_SCALE := 1.12
const WEAPON_TARGET_POS_A := Vector3(-0.64, 1.06, PLAY_ZONE_Z + 0.12)
const WEAPON_TARGET_POS_B := Vector3(0.64, 1.06, PLAY_ZONE_Z + 0.16)

# ── Mock content ────────────────────────────────────────────────────────────
const CARD_INFO := {
	"slash": {"name": "杀", "kind": "基本牌", "file": "res://assets/cards/slash.png"},
	"jink": {"name": "闪", "kind": "基本牌", "file": "res://assets/cards/jink.png"},
	"peach": {"name": "桃", "kind": "基本牌", "file": "res://assets/cards/peach.png"},
	"ex_nihilo": {"name": "无中生有", "kind": "锦囊牌", "file": "res://assets/cards/ex_nihilo.png"},
	"snatch": {"name": "顺手牵羊", "kind": "锦囊牌", "file": "res://assets/cards/snatch.png"},
	"archery_attack": {"name": "万箭齐发", "kind": "锦囊牌", "file": "res://assets/cards/archery_attack.png"},
	"duel": {"name": "决斗", "kind": "锦囊牌", "file": "res://assets/cards/duel.png"},
}

## Left → right for the six-card layout; shorter layouts take a prefix.
const HAND_ORDER := ["slash", "jink", "peach", "ex_nihilo", "snatch", "archery_attack"]

const LAYOUTS := [
	{"title": "六张 · 宽扇", "count": 6, "spacing": 0.80, "step_deg": 5.2, "sag": 0.050, "tilt_deg": -13.0, "yaw_cup": 2.2},
	{"title": "四张 · 舒展", "count": 4, "spacing": 0.94, "step_deg": 6.4, "sag": 0.042, "tilt_deg": -12.5, "yaw_cup": 2.8},
	{"title": "三张 · 聚扇", "count": 3, "spacing": 1.04, "step_deg": 8.2, "sag": 0.036, "tilt_deg": -12.0, "yaw_cup": 3.4},
]

const SEATS := [
	{"id": "zhugeliang", "title": "诸葛亮 · 蜀", "accent": Color(1.0, 0.46, 0.32), "pos": Vector3(-3.95, 0.0, -2.25), "scale": 0.88, "phase": 0.4},
	{"id": "caocao", "title": "曹操 · 魏 · 主公", "accent": Color(0.36, 0.62, 1.0), "pos": Vector3(0.0, 0.0, -2.95), "scale": 0.98, "phase": 1.9},
	{"id": "zhouyu", "title": "周瑜 · 吴", "accent": Color(0.32, 0.90, 0.62), "pos": Vector3(3.95, 0.0, -2.25), "scale": 0.88, "phase": 3.3},
]

# ── Runtime state ───────────────────────────────────────────────────────────
var _font_ui: SystemFont
var _font_bold: SystemFont
var _font_title: SystemFont
var _textures := {}
var _cam: Camera3D
var _hand_root: Node3D
var _cards: Array = []
var _seats: Array = []
var _own_seat = null
var _played_sample = null
var _zone_root: Node3D
var _seats_by_id := {}
var _equip_nodes := {}
var _judgment_nodes := {}
var _hand_fan_nodes := {}
var _info_targets: Array = []
var _hud: CanvasLayer
var _hovered = null
var _hovered_info: Dictionary = {}
var _layout_index := 0
var _time := 0.0
var _parallax := Vector2.ZERO

# Confirm-play mock state
var _hand_ids: Array[String] = []
var _playing_card = null
var _playing_card_b = null
var _playing_id := ""
var _playing_name := ""
var _play_phase := "idle"  # idle | flying | shown
var _play_elapsed := 0.0
var _play_reset_remaining := 0.0
var _fly_from_pos := Vector3.ZERO
var _fly_to_pos := PLAY_TARGET_POS
var _fly_from_basis := Basis.IDENTITY
var _fly_to_basis := Basis.IDENTITY
var _fly_from_scale := Vector3.ONE
var _fly_to_scale := Vector3.ONE * PLAY_TARGET_SCALE
var _play_is_weapon := false
var _fly2_from_pos := Vector3.ZERO
var _fly2_to_pos := WEAPON_TARGET_POS_B
var _fly2_from_basis := Basis.IDENTITY
var _fly2_to_basis := Basis.IDENTITY
var _fly2_from_scale := Vector3.ONE
var _fly2_to_scale := Vector3.ONE * WEAPON_TARGET_SCALE

# CLI / automation
var _shot_path := ""
var _demo := ""
var _selftest := false
var _shot_delay := 1.9
var _shot_elapsed := 0.0
var _shot_saved := false
var _live_hover := true
var _forced_hover_index := -1
var _forced_info_key := ""
var _forced_skill_tooltip_id := ""
var _forced_tooltip_offset := Vector2(26.0, 18.0)
var _tooltip_anchor := Vector2.ZERO

# R4 mock player skill state: idle -> armed (waiting for a hand card) -> used; reset restores idle.
var _skill_state := "idle"
var _armed_skill_id := ""
var _used_skill_id := ""
var _skill_hover_id := ""
# R4: active weapon mock (丈八蛇矛): idle -> armed -> pick 2 hand cards -> right-click confirm. Resets to idle.
var _weapon_state := "idle"
var _weapon_armed_id := ""
var _weapon_selected: Array = []

# Self-test bookkeeping
var _test_checks := 0
var _test_failures: Array[String] = []


func _ready() -> void:
	_parse_args()
	_live_hover = _shot_path == "" and not _selftest
	_setup_fonts()
	_load_textures()
	_build_environment()
	_build_camera()
	_build_lights()
	_build_table()
	_build_seats()
	_build_props()
	_build_player_zones()
	_build_atmosphere()
	_build_hand()
	_build_hud()
	_apply_demo()
	_update_hud()
	print("Godot prototype ready: forward_plus=%s cards=%d seats=%d info_targets=%d layout=%s" % [str(RenderingServer.get_current_rendering_method()), _cards.size(), _seats.size(), _info_targets.size(), String(LAYOUTS[_layout_index]["title"])])
	if _selftest:
		_run_selftest.call_deferred()


func _parse_args() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--shot="):
			_shot_path = arg.substr(7)
		elif arg.begins_with("--demo="):
			_demo = arg.substr(7)
		elif arg.begins_with("--shot-delay="):
			_shot_delay = float(arg.substr(13))
		elif arg == "--selftest":
			_selftest = true


# ── Fonts & textures ────────────────────────────────────────────────────────

func _setup_fonts() -> void:
	_font_ui = SystemFont.new()
	_font_ui.font_names = PackedStringArray(["Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "SimHei"])
	_font_bold = SystemFont.new()
	_font_bold.font_names = PackedStringArray(["Microsoft YaHei UI", "Microsoft YaHei", "SimHei", "Noto Sans CJK SC"])
	_font_bold.font_weight = 700
	_font_title = SystemFont.new()
	_font_title.font_names = PackedStringArray(["KaiTi", "STKaiti", "SimSun", "Microsoft YaHei"])
	_font_title.font_weight = 700


func _load_texture(path: String) -> Texture2D:
	var abs_path := ProjectSettings.globalize_path(path)
	var img := Image.new()
	var err := img.load(abs_path)
	if err != OK:
		push_error("Prototype asset missing: %s (error %d). Run `node godot/prototype/tools/sync-assets.mjs` first." % [path, err])
		return null
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


func _load_textures() -> void:
	for id in CARD_INFO.keys():
		var info: Dictionary = CARD_INFO[id]
		_textures["card:" + String(id)] = _load_texture(String(info["file"]))
	_textures["card_back"] = _load_texture("res://assets/system/card-back.png")
	for seat in SEATS:
		var seat_id := String(seat["id"])
		_textures["seat:" + seat_id] = _load_texture("res://assets/generals/%s.png" % seat_id)
	_textures["seat:" + String(OWN_SEAT["id"])] = _load_texture("res://assets/generals/%s.png" % String(OWN_SEAT["id"]))
	for equip_id in MockData.EQUIP_INFO.keys():
		_textures["card:" + String(equip_id)] = _load_texture(String(MockData.EQUIP_INFO[equip_id]["file"]))
	for judgment_id in MockData.JUDGMENT_INFO.keys():
		var jinfo: Dictionary = MockData.JUDGMENT_INFO[judgment_id]
		if String(jinfo["file"]) != "":
			_textures["card:" + String(judgment_id)] = _load_texture(String(jinfo["file"]))
		else:
			_textures["placeholder:" + String(judgment_id)] = _make_placeholder_supply_art()


## 兵粮寸断 has no card art in public/assets/image. Build a parchment placeholder entirely in memory.
## No source image is read, cropped, recolored or recompressed: every pixel is deterministic code.
func _make_placeholder_supply_art() -> ImageTexture:
	var w := 200
	var h := 281
	var img := Image.create(w, h, false, Image.FORMAT_RGBA8)
	var parchment_light := Color(0.86, 0.77, 0.57)
	var parchment_dark := Color(0.56, 0.44, 0.27)
	var ink := Color(0.19, 0.115, 0.07)
	var gold := Color(0.78, 0.57, 0.27)
	var crimson := Color(0.36, 0.115, 0.085)
	for y in range(h):
		for x in range(w):
			var u := float(x) / float(w - 1)
			var v := float(y) / float(h - 1)
			var dx := (u - 0.5) * 2.0
			var dy := (v - 0.43) * 2.0
			var r := clampf(sqrt(dx * dx * 0.8 + dy * dy * 0.6), 0.0, 1.0)
			var col := parchment_light.lerp(parchment_dark, smoothstep(0.22, 1.0, r))
			var raw: float = sin(float(x) * 12.9898 + float(y) * 78.233) * 43758.5453
			var fiber: float = (raw - floorf(raw) - 0.5) * 0.05
			col = Color(clampf(col.r + fiber, 0.0, 1.0), clampf(col.g + fiber, 0.0, 1.0), clampf(col.b + fiber, 0.0, 1.0))
			var edge := mini(mini(x, w - 1 - x), mini(y, h - 1 - y))
			if edge < 5:
				col = ink
			elif edge < 7:
				col = Color(0.115, 0.065, 0.04)
			elif edge < 10:
				col = gold
			elif edge < 12:
				col = Color(0.32, 0.205, 0.11)
			# Dark red title band with a gold hairline.
			if y >= 18 and y <= 64 and x >= 16 and x <= w - 17:
				if y <= 20 or y >= 62 or x <= 18 or x >= w - 19:
					col = Color(0.84, 0.63, 0.31)
				else:
					col = crimson.lerp(Color(0.225, 0.075, 0.06), clampf(float(y - 21) / 40.0, 0.0, 1.0))
			# Round seal behind the single-character emblem.
			var ex := float(x) - 100.0
			var ey := float(y) - 132.0
			var rd := sqrt(ex * ex + ey * ey)
			if rd >= 24.5 and rd <= 27.5:
				col = Color(0.56, 0.18, 0.11)
			elif rd < 24.0:
				col = col.lerp(Color(0.80, 0.45, 0.30), 0.15)
			# Two rules before the footer note.
			if (y == 218 or y == 245) and x >= 22 and x <= w - 23:
				col = col.darkened(0.30)
			img.set_pixel(x, y, col)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


# ── Environment, camera, lights ─────────────────────────────────────────────

func _build_environment() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.010, 0.014, 0.024)
	env.background_energy_multiplier = 1.0
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.46, 0.52, 0.64)
	env.ambient_light_energy = 0.55
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.05
	env.tonemap_white = 1.15
	env.glow_enabled = true
	env.glow_intensity = 0.55
	env.glow_strength = 1.0
	env.glow_bloom = 0.10
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_ADDITIVE
	env.glow_hdr_threshold = 0.95
	env.glow_hdr_scale = 2.0
	env.ssao_enabled = true
	env.ssao_radius = 0.9
	env.ssao_intensity = 1.6
	env.ssao_power = 1.5
	env.adjustment_enabled = true
	env.adjustment_contrast = 1.05
	env.adjustment_saturation = 1.06
	var world_env := WorldEnvironment.new()
	world_env.name = "WorldEnvironment"
	world_env.environment = env
	add_child(world_env)


func _build_camera() -> void:
	_cam = Camera3D.new()
	_cam.name = "TableCamera"
	_cam.fov = CAM_FOV
	_cam.near = 0.1
	_cam.far = 90.0
	add_child(_cam)
	_cam.position = CAM_BASE_POS
	_cam.look_at(CAM_TARGET, Vector3.UP)
	var attrs := CameraAttributesPractical.new()
	# R3: camera pulled back ~1.33x for the log panel; retuned so hand (~11.2), trays (~12.2) and seats (~15.6) stay sharp.
	attrs.dof_blur_far_enabled = true
	attrs.dof_blur_far_distance = 16.2
	attrs.dof_blur_far_transition = 4.0
	attrs.dof_blur_near_enabled = true
	attrs.dof_blur_near_distance = 9.2
	attrs.dof_blur_near_transition = 2.2
	attrs.dof_blur_amount = 0.05
	_cam.attributes = attrs
	_cam.current = true


func _build_lights() -> void:
	var key := SpotLight3D.new()
	key.name = "WarmKey"
	key.light_color = Color(1.0, 0.86, 0.68)
	key.light_energy = 5.6
	key.light_specular = 0.8
	key.spot_range = 26.0
	key.spot_angle = 46.0
	key.spot_angle_attenuation = 1.1
	key.spot_attenuation = 0.9
	key.shadow_enabled = true
	key.shadow_bias = 0.04
	key.shadow_blur = 1.8
	add_child(key)
	key.position = Vector3(-3.0, 8.6, 5.8)
	key.look_at(Vector3(0.0, 0.3, 0.55), Vector3.UP)

	var cool_fill := OmniLight3D.new()
	cool_fill.name = "CoolFill"
	cool_fill.light_color = Color(0.42, 0.60, 1.0)
	cool_fill.light_energy = 1.2
	cool_fill.light_specular = 0.5
	cool_fill.omni_range = 16.0
	cool_fill.omni_attenuation = 1.0
	cool_fill.position = Vector3(5.0, 5.6, 3.4)
	cool_fill.shadow_enabled = false
	add_child(cool_fill)

	var back_rim := OmniLight3D.new()
	back_rim.name = "AmberBackRim"
	back_rim.light_color = Color(1.0, 0.62, 0.34)
	back_rim.light_energy = 1.6
	back_rim.light_specular = 0.7
	back_rim.omni_range = 11.0
	back_rim.omni_attenuation = 1.0
	back_rim.position = Vector3(0.0, 3.6, -4.9)
	back_rim.shadow_enabled = false
	add_child(back_rim)

	var warm_bounce := OmniLight3D.new()
	warm_bounce.name = "WarmBounce"
	warm_bounce.light_color = Color(1.0, 0.82, 0.62)
	warm_bounce.light_energy = 1.35
	warm_bounce.light_specular = 0.35
	warm_bounce.omni_range = 9.5
	warm_bounce.omni_attenuation = 1.2
	warm_bounce.position = Vector3(0.0, 3.2, 4.8)
	warm_bounce.shadow_enabled = false
	add_child(warm_bounce)


# ── Materials helpers ───────────────────────────────────────────────────────

func _mat(color: Color, metallic: float, roughness: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.metallic = metallic
	m.roughness = roughness
	return m


func _gold_material(energy := 0.12) -> StandardMaterial3D:
	var m := _mat(Color(0.96, 0.76, 0.40), 0.82, 0.27)
	m.emission_enabled = true
	m.emission = Color(1.0, 0.62, 0.28)
	m.emission_energy_multiplier = energy
	return m


func _add_mesh(parent: Node3D, mesh: Mesh, material: Material, mesh_pos: Vector3, mesh_name := "") -> MeshInstance3D:
	var node := MeshInstance3D.new()
	if mesh_name != "":
		node.name = mesh_name
	node.mesh = mesh
	node.material_override = material
	node.position = mesh_pos
	parent.add_child(node)
	return node


func _box_mesh(size: Vector3) -> BoxMesh:
	var m := BoxMesh.new()
	m.size = size
	return m


# ── Table ───────────────────────────────────────────────────────────────────

func _build_table() -> void:
	var floor_mat := _mat(Color(0.035, 0.045, 0.07), 0.3, 0.42)
	var floor_mesh := PlaneMesh.new()
	floor_mesh.size = Vector2(70.0, 70.0)
	_add_mesh(self, floor_mesh, floor_mat, Vector3(0.0, -0.42, 0.0), "Floor")

	var felt_mat := ShaderMaterial.new()
	felt_mat.shader = FELT_SHADER
	var felt_mesh := PlaneMesh.new()
	felt_mesh.size = Vector2(TABLE_W, TABLE_D)
	_add_mesh(self, felt_mesh, felt_mat, Vector3(0.0, 0.004, 0.0), "FeltMat")

	var apron_mat := _mat(Color(0.075, 0.05, 0.036), 0.25, 0.42)
	_add_mesh(self, _box_mesh(Vector3(TABLE_W + 1.4, 0.16, TABLE_D + 1.4)), apron_mat, Vector3(0.0, -0.33, 0.0), "TableApron")

	var slab_mat := _mat(Color(0.11, 0.072, 0.048), 0.35, 0.32)
	_add_mesh(self, _box_mesh(Vector3(TABLE_W + 0.9, 0.25, TABLE_D + 0.9)), slab_mat, Vector3(0.0, -0.125, 0.0), "TableSlab")

	# Brass inlay rails around the felt.
	var gold := _gold_material(0.10)
	var gold_dim := _gold_material(0.05)
	var outer_x := TABLE_W * 0.5 - 0.12
	var outer_z := TABLE_D * 0.5 - 0.12
	var rail_t := 0.07
	var rail_h := 0.04
	var rail_y := 0.024
	var h_len := outer_x * 2.0 + rail_t
	var v_len := outer_z * 2.0 + rail_t
	_add_mesh(self, _box_mesh(Vector3(h_len, rail_h, rail_t)), gold, Vector3(0.0, rail_y, outer_z), "RailFar")
	_add_mesh(self, _box_mesh(Vector3(h_len, rail_h, rail_t)), gold, Vector3(0.0, rail_y, -outer_z), "RailNear")
	_add_mesh(self, _box_mesh(Vector3(rail_t, rail_h, v_len)), gold, Vector3(outer_x, rail_y, 0.0), "RailRight")
	_add_mesh(self, _box_mesh(Vector3(rail_t, rail_h, v_len)), gold, Vector3(-outer_x, rail_y, 0.0), "RailLeft")

	var inner_x := outer_x - 0.15
	var inner_z := outer_z - 0.15
	var thin := 0.026
	var thin_h := 0.022
	var thin_y := 0.017
	_add_mesh(self, _box_mesh(Vector3(inner_x * 2.0 + thin, thin_h, thin)), gold_dim, Vector3(0.0, thin_y, inner_z), "InlayFar")
	_add_mesh(self, _box_mesh(Vector3(inner_x * 2.0 + thin, thin_h, thin)), gold_dim, Vector3(0.0, thin_y, -inner_z), "InlayNear")
	_add_mesh(self, _box_mesh(Vector3(thin, thin_h, inner_z * 2.0 + thin)), gold_dim, Vector3(inner_x, thin_y, 0.0), "InlayRight")
	_add_mesh(self, _box_mesh(Vector3(thin, thin_h, inner_z * 2.0 + thin)), gold_dim, Vector3(-inner_x, thin_y, 0.0), "InlayLeft")

	var stud_mesh := SphereMesh.new()
	stud_mesh.radius = 0.085
	stud_mesh.height = 0.10
	stud_mesh.radial_segments = 20
	stud_mesh.rings = 8
	var stud_mat := _gold_material(0.26)
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			_add_mesh(self, stud_mesh, stud_mat, Vector3(sx * (outer_x - 0.035), 0.04, sz * (outer_z - 0.035)))


# ── Seats ───────────────────────────────────────────────────────────────────

func _build_seats() -> void:
	for cfg in SEATS:
		var seat = Seat3D.new()
		var seat_id := String(cfg["id"])
		seat.name = "Seat_" + seat_id
		add_child(seat)
		seat.position = cfg["pos"]
		seat.configure(_textures["seat:" + seat_id], cfg["accent"], float(cfg["phase"]), String(cfg["title"]), _font_bold, float(cfg["scale"]))
		seat.face_camera(_cam.global_position, 0.0, true)
		_seats.append(seat)
		_seats_by_id[seat_id] = seat
		# Tight box around the portrait/standee only; overlay cards sit in front and take picking priority.
		_register_info_target("general:" + seat_id, "general", seat_id, "", "", seat, Vector3(0.0, 1.45, 0.02), Vector3(1.0, 1.10, 0.14))

	# The player's own general sits bottom-left, beside the hand fan.
	var own = Seat3D.new()
	var own_id := String(OWN_SEAT["id"])
	own.name = "Seat_" + own_id
	add_child(own)
	own.position = OWN_SEAT["pos"]
	own.configure(_textures["seat:" + own_id], OWN_SEAT["accent"], float(OWN_SEAT["phase"]), String(OWN_SEAT["title"]), _font_bold, float(OWN_SEAT["scale"]))
	own.face_camera(_cam.global_position, 0.0, true)
	_own_seat = own
	_seats.append(own)
	_seats_by_id["you"] = own
	_register_info_target("general:you", "general", "you", "", "", own, Vector3(0.0, 1.45, 0.02), Vector3(1.0, 1.10, 0.14))


# ── Table props: play zone, sample face-up card, draw pile ───────────────────

func _build_props() -> void:
	# --- engraved play zone ---
	var zone_w := 3.25
	var zone_d := 2.35
	var zone_top := 0.034
	var zone_mat := _mat(Color(0.042, 0.088, 0.098), 0.30, 0.34)
	_add_mesh(self, _box_mesh(Vector3(zone_w, 0.03, zone_d)), zone_mat, Vector3(0.0, 0.019, PLAY_ZONE_Z), "PlayZone")

	var trim := _gold_material(0.10)
	var trim_t := 0.026
	var trim_h := 0.022
	var half_x := zone_w * 0.5 - 0.07
	var half_z := zone_d * 0.5 - 0.07
	var trim_y := zone_top + 0.008
	_add_mesh(self, _box_mesh(Vector3(half_x * 2.0 + trim_t, trim_h, trim_t)), trim, Vector3(0.0, trim_y, PLAY_ZONE_Z + half_z), "ZoneTrimFront")
	_add_mesh(self, _box_mesh(Vector3(half_x * 2.0 + trim_t, trim_h, trim_t)), trim, Vector3(0.0, trim_y, PLAY_ZONE_Z - half_z), "ZoneTrimBack")
	_add_mesh(self, _box_mesh(Vector3(trim_t, trim_h, half_z * 2.0 + trim_t)), trim, Vector3(half_x, trim_y, PLAY_ZONE_Z), "ZoneTrimRight")
	_add_mesh(self, _box_mesh(Vector3(trim_t, trim_h, half_z * 2.0 + trim_t)), trim, Vector3(-half_x, trim_y, PLAY_ZONE_Z), "ZoneTrimLeft")
	var zone_stud := SphereMesh.new()
	zone_stud.radius = 0.045
	zone_stud.height = 0.055
	zone_stud.radial_segments = 16
	zone_stud.rings = 6
	var stud_mat := _gold_material(0.22)
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			_add_mesh(self, zone_stud, stud_mat, Vector3(sx * half_x, zone_top + 0.014, PLAY_ZONE_Z + sz * half_z))

	# --- sample played card (static, real art) ---
	var holder := Node3D.new()
	holder.name = "PlayedCardHolder"
	holder.position = Vector3(0.0, zone_top + Card3D.CARD_DEPTH * 0.5 + 0.004, PLAY_ZONE_Z)
	holder.rotation.y = deg_to_rad(-7.0)
	add_child(holder)
	var played = Card3D.new()
	played.name = "PlayedCard_" + PLAY_CARD_ID
	holder.add_child(played)
	_played_sample = played
	var info: Dictionary = CARD_INFO[PLAY_CARD_ID]
	played.interactive = false
	played.configure(PLAY_CARD_ID, String(info["name"]), String(info["kind"]), _textures["card:" + PLAY_CARD_ID], _textures["card_back"], HALO_SHADER)
	played.rotation_degrees = Vector3(-90.0, 0.0, 0.0)

	# --- draw pile placeholder: layered card backs ---
	var deck_root := Node3D.new()
	deck_root.name = "DrawPile"
	deck_root.position = DECK_POS
	deck_root.rotation.y = deg_to_rad(-11.0)
	add_child(deck_root)
	var deck_w := 0.80
	var deck_h := 1.12
	var layers := 16
	var layer_step := 0.0175
	var edge_mat := _mat(Color(0.16, 0.115, 0.07), 0.55, 0.42)
	var back_mat := StandardMaterial3D.new()
	back_mat.albedo_texture = _textures["card_back"]
	back_mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	back_mat.roughness = 0.55
	back_mat.metallic_specular = 0.35
	back_mat.emission_enabled = true
	back_mat.emission = Color(1.0, 0.82, 0.62)
	back_mat.emission_energy_multiplier = 0.035
	for i in range(layers):
		var layer := Node3D.new()
		var jitter_seed := float(i)
		var jx := sin(jitter_seed * 12.9898) * 0.013
		var jz := sin(jitter_seed * 78.233) * 0.013
		var jr := sin(jitter_seed * 37.719) * deg_to_rad(1.4)
		layer.position = Vector3(jx, 0.002 + float(i) * layer_step, jz)
		layer.rotation.y = jr
		deck_root.add_child(layer)
		_add_mesh(layer, _box_mesh(Vector3(deck_w, 0.016, deck_h)), edge_mat, Vector3(0.0, 0.008, 0.0))
		var top_quad := QuadMesh.new()
		top_quad.size = Vector2(deck_w, deck_h)
		var top_mi := MeshInstance3D.new()
		top_mi.mesh = top_quad
		top_mi.material_override = back_mat
		top_mi.position = Vector3(0.0, 0.0168, 0.0)
		top_mi.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
		layer.add_child(top_mi)

	# --- small in-world tags (billboards so they stay readable at this camera angle) ---
	_add_world_tag("出牌区", Vector3(2.28, 0.24, PLAY_ZONE_Z + 0.18), 112, 0.00185, Color(1.0, 0.90, 0.70))
	_add_world_tag("牌堆", Vector3(DECK_POS.x + 0.02, 0.27, DECK_POS.z + 0.88), 112, 0.00185, Color(1.0, 0.90, 0.70))


# ── Equipment / judgment zones (own bottom-right trays + opponent mini racks) ─

func _register_info_target(p_key: String, p_category: String, p_player: String, p_slot: String, p_card: String, p_node: Node3D, p_center: Vector3, p_half: Vector3) -> void:
	_info_targets.append({
		"key": p_key,
		"category": p_category,
		"player": p_player,
		"slot": p_slot,
		"card": p_card,
		"node": p_node,
		"center": p_center,
		"half": p_half,
	})


func _make_zone_root(node_name: String, origin: Vector3, yaw_deg: float) -> Node3D:
	var root := Node3D.new()
	root.name = node_name
	root.position = origin
	root.rotation_degrees = Vector3(TRAY_TILT_DEG, yaw_deg, 0.0)
	_zone_root.add_child(root)
	return root


func _make_zone_plate(parent: Node3D, size: Vector2, fill: Color, border: Color, radius: float, border_width: float) -> MeshInstance3D:
	var mat := ShaderMaterial.new()
	mat.shader = ZONE_PLATE_SHADER
	mat.set_shader_parameter("fill_color", fill)
	mat.set_shader_parameter("border_color", border)
	mat.set_shader_parameter("quad_size", size)
	mat.set_shader_parameter("radius", radius)
	mat.set_shader_parameter("border_width", border_width)
	var quad := QuadMesh.new()
	quad.size = size
	var mi := MeshInstance3D.new()
	mi.name = "Plate"
	mi.mesh = quad
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi


func _add_plate_heading(parent: Node3D, text: String, local_pos: Vector3, color: Color) -> Label3D:
	var label := Label3D.new()
	label.name = "Heading_" + text
	label.text = text
	label.font = _font_bold
	label.font_size = 112
	label.pixel_size = 0.00172
	label.modulate = color
	label.outline_size = 8
	label.outline_modulate = Color(0.025, 0.03, 0.045, 0.92)
	label.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	label.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	label.position = local_pos
	parent.add_child(label)
	return label


func _create_zone_card(parent: Node3D, card_id: String, display_name: String, kind: String, tex: Texture2D, local_pos: Vector3, card_scale: float, is_placeholder: bool) -> Node3D:
	var card = Card3D.new()
	card.name = "ZoneCard_" + card_id
	parent.add_child(card)
	card.configure(card_id, display_name, kind, tex, _textures["card_back"], HALO_SHADER)
	# Static pose driven by the zone parent; free-flight mode here only animates the hover rim glow.
	card.begin_free_flight(0.0, Color(1.0, 0.88, 0.62))
	card.set_static_brightness(0.19)
	card.position = local_pos
	card.scale = Vector3.ONE * card_scale
	if is_placeholder:
		_decorate_placeholder_card(card)
	return card


## Printed text layers over the procedural parchment face of 兵粮寸断 (real art cards are untouched).
func _decorate_placeholder_card(card) -> void:
	card.add_face_label("兵粮寸断", _font_title, 76, 0.00265, Vector3(0.0, 0.494, 0.0), Color(1.0, 0.88, 0.62), 5, Color(0.19, 0.06, 0.035, 0.92))
	card.add_face_label("延时锦囊 · 程序占位", _font_ui, 38, 0.0015, Vector3(0.0, 0.305, 0.0), Color(0.40, 0.13, 0.09), 0)
	card.add_face_label("粮", _font_title, 92, 0.00245, Vector3(0.0, 0.045, 0.0), Color(0.52, 0.16, 0.10), 0)
	card.add_face_label("判定阶段进行判定：\n若结果不为梅花，\n跳过摸牌阶段。", _font_bold, 37, 0.00152, Vector3(0.0, -0.225, 0.0), Color(0.205, 0.115, 0.07), 0)
	card.add_face_label("占位牌面 · 无官方卡图", _font_ui, 31, 0.00125, Vector3(0.0, -0.467, 0.0), Color(0.40, 0.15, 0.105), 0)


func _create_empty_slot(parent: Node3D, slot: String, local_pos: Vector3, card_scale: float) -> Node3D:
	var anchor := Node3D.new()
	anchor.name = "EmptySlot_" + slot
	parent.add_child(anchor)
	anchor.position = local_pos
	anchor.scale = Vector3.ONE * card_scale
	var accent: Color = MockData.SLOT_ACCENT[slot]
	var outer_mat := StandardMaterial3D.new()
	outer_mat.albedo_color = accent.darkened(0.38)
	outer_mat.metallic = 0.55
	outer_mat.roughness = 0.32
	outer_mat.emission_enabled = true
	outer_mat.emission = accent
	outer_mat.emission_energy_multiplier = 0.24
	var inner_mat := _mat(Color(0.026, 0.043, 0.062), 0.30, 0.42)
	_add_mesh(anchor, _box_mesh(Vector3(1.0, 1.405, 0.020)), outer_mat, Vector3.ZERO)
	_add_mesh(anchor, _box_mesh(Vector3(0.88, 1.24, 0.030)), inner_mat, Vector3(0.0, 0.0, 0.006))

	var main_label := Label3D.new()
	main_label.name = "SlotLabel"
	main_label.text = String(MockData.SLOT_NAME[slot])
	main_label.font = _font_bold
	main_label.font_size = 112
	main_label.pixel_size = 0.00335
	main_label.modulate = accent.lightened(0.48)
	main_label.outline_size = 6
	main_label.outline_modulate = Color(0.02, 0.03, 0.04, 0.5)
	main_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	main_label.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	main_label.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	main_label.position = Vector3(0.0, 0.075, 0.027)
	anchor.add_child(main_label)

	var sub_label := Label3D.new()
	sub_label.name = "SlotHint"
	sub_label.text = "空槽"
	sub_label.font = _font_ui
	sub_label.font_size = 84
	sub_label.pixel_size = 0.00275
	sub_label.modulate = Color(0.95, 0.90, 0.80, 0.95)
	sub_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	sub_label.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	sub_label.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sub_label.position = Vector3(0.0, -0.215, 0.027)
	anchor.add_child(sub_label)
	return anchor


func _build_player_zones() -> void:
	_zone_root = Node3D.new()
	_zone_root.name = "PlayerZones"
	add_child(_zone_root)
	_build_own_equipment_tray()
	_build_own_judgment_tray()
	for player_id in OPPONENT_IDS:
		_build_opponent_zones(String(player_id))


func _build_own_equipment_tray() -> void:
	var root := _make_zone_root("OwnEquipTray", OWN_EQUIP_TRAY_ORIGIN, 0.0)
	_make_zone_plate(root, Vector2(2.24, 1.02), PLATE_FILL_EQUIP, PLATE_BORDER_EQUIP, 0.11, 0.015)
	_add_plate_heading(root, "装备区", Vector3(0.0, 0.34, 0.012), Color(1.0, 0.90, 0.68))
	_equip_nodes["you"] = {}
	var equipment: Dictionary = MockData.MOCK_LOADOUTS["you"]["equipment"]
	for i in range(MockData.EQUIP_SLOT_ORDER.size()):
		var slot := String(MockData.EQUIP_SLOT_ORDER[i])
		var local_pos := Vector3((float(i) - 1.5) * OWN_EQUIP_SPACING, OWN_EQUIP_CARD_Y, OWN_EQUIP_CARD_Z)
		var equip_id := String(equipment.get(slot, ""))
		var node: Node3D
		if equip_id != "":
			var info: Dictionary = MockData.EQUIP_INFO[equip_id]
			node = _create_zone_card(root, equip_id, String(info["name"]), "装备牌", _textures["card:" + equip_id], local_pos, OWN_EQUIP_SCALE, false)
			_register_info_target("equipment:you:" + slot, "equipment", "you", slot, equip_id, node, Vector3.ZERO, Vector3(0.5, 0.7025, 0.06))
		else:
			node = _create_empty_slot(root, slot, local_pos, OWN_EQUIP_SCALE)
			_register_info_target("slot:you:" + slot, "slot", "you", slot, "", node, Vector3.ZERO, Vector3(0.5, 0.7025, 0.06))
		_equip_nodes["you"][slot] = node


func _build_own_judgment_tray() -> void:
	var root := _make_zone_root("OwnJudgmentTray", OWN_JUDGMENT_TRAY_ORIGIN, 0.0)
	_make_zone_plate(root, Vector2(1.62, 0.98), PLATE_FILL_JUDGMENT, PLATE_BORDER_JUDGMENT, 0.10, 0.015)
	_add_plate_heading(root, "判定区", Vector3(0.0, 0.34, 0.012), Color(0.93, 0.84, 1.0))
	_judgment_nodes["you"] = []
	var judgments: Array = MockData.MOCK_LOADOUTS["you"]["judgments"]
	for i in range(judgments.size()):
		var judgment_id := String(judgments[i])
		var jinfo: Dictionary = MockData.JUDGMENT_INFO[judgment_id]
		var is_placeholder := bool(jinfo.get("placeholder", false))
		var lx := (float(i) - float(judgments.size() - 1) * 0.5) * OWN_JUDGMENT_SPACING
		var local_pos := Vector3(lx, OWN_EQUIP_CARD_Y, 0.06)
		var tex: Texture2D = _textures["placeholder:" + judgment_id] if is_placeholder else _textures["card:" + judgment_id]
		var card = _create_zone_card(root, judgment_id, String(jinfo["name"]), "延时锦囊", tex, local_pos, OWN_JUDGMENT_SCALE, is_placeholder)
		card.rotation_degrees = Vector3(0.0, 0.0, JUDGMENT_TAP_ROLL_DEG)
		_judgment_nodes["you"].append(card)
		_register_info_target("judgment:you:" + judgment_id, "judgment", "you", "", judgment_id, card, Vector3.ZERO, Vector3(0.5, 0.7025, 0.06))


func _create_hand_back_card(parent: Node3D, node_name: String, local_pos: Vector3, card_scale: float) -> Node3D:
	var card = Card3D.new()
	card.name = node_name
	parent.add_child(card)
	# Both sides use the real card-back texture; the camera sees the front quad as a face-down card back.
	card.configure("card_back", "手牌", "手牌背面", _textures["card_back"], _textures["card_back"], HALO_SHADER)
	card.begin_free_flight(0.0, Color(1.0, 0.88, 0.62))
	card.set_static_brightness(0.28)
	card.set_gilded_edge(0.24)
	card.position = local_pos
	card.scale = Vector3.ONE * card_scale
	return card


## R3: no racks or plates around opponents. Judgments peek over the top edge, equipment sits at the
## lower-left front and a face-down hand fan sits on the lower-right corner - all as children of the
## Seat3D root, so they follow its yaw/scale and keep real card depth, lighting and hover glow.
func _build_opponent_zones(player_id: String) -> void:
	var seat: Node3D = _seats_by_id[player_id]
	var loadout: Dictionary = MockData.MOCK_LOADOUTS[player_id]

	# --- judgments across the top edge / above the head (only actual cards) ---
	var judge_root := Node3D.new()
	judge_root.name = "JudgmentOverlay_" + player_id
	seat.add_child(judge_root)
	_judgment_nodes[player_id] = []
	var judgments: Array = loadout["judgments"]
	var j_count := judgments.size()
	for i in range(j_count):
		var judgment_id := String(judgments[i])
		var jinfo: Dictionary = MockData.JUDGMENT_INFO[judgment_id]
		var is_placeholder := bool(jinfo.get("placeholder", false))
		var t := float(i) - float(j_count - 1) * 0.5
		# R4: flat, horizontal, evenly spaced, all at the same height/depth, upright (rotation zero).
		var jpos := Vector3(t * OPP_JUDGE_SPACING, OPP_JUDGE_BASE_Y, OPP_JUDGE_Z)
		var tex: Texture2D = _textures["placeholder:" + judgment_id] if is_placeholder else _textures["card:" + judgment_id]
		var card = _create_zone_card(judge_root, judgment_id, String(jinfo["name"]), "延时锦囊", tex, jpos, OPP_JUDGE_SCALE, is_placeholder)
		card.rotation_degrees = Vector3(0.0, 0.0, JUDGMENT_TAP_ROLL_DEG)
		card.set_meta("overlay_role", "judgment_tapped_top")
		_judgment_nodes[player_id].append(card)
		_register_info_target("judgment:%s:%s" % [player_id, judgment_id], "judgment", player_id, "", judgment_id, card, Vector3.ZERO, Vector3(0.5, 0.7025, 0.06))

	# --- equipment fanned over the lower-left corner in front of the portrait (no empty slots) ---
	var equip_root := Node3D.new()
	equip_root.name = "EquipOverlay_" + player_id
	seat.add_child(equip_root)
	_equip_nodes[player_id] = {}
	var equips: Array = []
	var equipment: Dictionary = loadout["equipment"]
	for slot in MockData.EQUIP_SLOT_ORDER:
		var equip_id := String(equipment.get(String(slot), ""))
		if equip_id != "":
			equips.append({"slot": String(slot), "id": equip_id})
	var e_count := equips.size()
	for i in range(e_count):
		var entry: Dictionary = equips[i]
		var slot := String(entry["slot"])
		var equip_id := String(entry["id"])
		var info: Dictionary = MockData.EQUIP_INFO[equip_id]
		var t := float(i) - float(e_count - 1) * 0.5
		var epos := Vector3(
			OPP_EQUIP_BASE_X + t * OPP_EQUIP_SPACING,
			OPP_EQUIP_BASE_Y - OPP_EQUIP_SAG * t * t,
			OPP_EQUIP_Z + float(i) * OPP_EQUIP_Z_STEP,
		)
		var card = _create_zone_card(equip_root, equip_id, String(info["name"]), "装备牌", _textures["card:" + equip_id], epos, OPP_EQUIP_SCALE, false)
		var roll := -t * OPP_EQUIP_STEP_DEG + (OPP_EQUIP_SINGLE_ROLL_DEG if e_count == 1 else 0.0)
		card.rotation_degrees = Vector3(0.0, 0.0, roll)
		card.set_meta("overlay_role", "equipment_lower_left")
		_equip_nodes[player_id][slot] = card
		_register_info_target("equipment:%s:%s" % [player_id, slot], "equipment", player_id, slot, equip_id, card, Vector3.ZERO, Vector3(0.5, 0.7025, 0.06))

	# --- face-down hand fan over the lower-right corner (mock count, real card-back texture) ---
	var hand_root := Node3D.new()
	hand_root.name = "HandFan_" + player_id
	seat.add_child(hand_root)
	_hand_fan_nodes[player_id] = []
	var hand_count := int(loadout.get("hand_count", 0))
	for i in range(hand_count):
		var t := float(i) - float(hand_count - 1) * 0.5
		var hpos := Vector3(
			OPP_HAND_BASE_X + t * OPP_HAND_SPACING,
			OPP_HAND_BASE_Y - OPP_HAND_SAG * t * t,
			OPP_HAND_Z + float(i) * OPP_HAND_Z_STEP,
		)
		var card = _create_hand_back_card(hand_root, "HandBack_%s_%d" % [player_id, i], hpos, OPP_HAND_SCALE)
		card.rotation_degrees = Vector3(0.0, 0.0, -t * OPP_HAND_STEP_DEG)
		card.set_meta("overlay_role", "hand_fan_lower_right")
		_hand_fan_nodes[player_id].append(card)
		_register_info_target("hand:%s:%d" % [player_id, i], "hand", player_id, "", "", card, Vector3.ZERO, Vector3(0.5, 0.7025, 0.06))
	# Small count tag sits just right of the fan (the fan itself is countable by its gilded card edges too).
	if hand_count > 0:
		var count_tag := Label3D.new()
		count_tag.name = "HandCountTag"
		count_tag.text = "%d 张" % hand_count
		count_tag.font = _font_bold
		count_tag.font_size = 92
		count_tag.pixel_size = 0.00245
		count_tag.modulate = Color(1.0, 0.88, 0.62)
		count_tag.outline_size = 14
		count_tag.outline_modulate = Color(0.055, 0.035, 0.025, 0.98)
		count_tag.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
		count_tag.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		count_tag.position = Vector3(OPP_HAND_BASE_X + float(hand_count - 1) * 0.5 * OPP_HAND_SPACING + 0.44, OPP_HAND_BASE_Y - 0.19, OPP_HAND_Z + 0.095)
		hand_root.add_child(count_tag)


func _add_world_tag(text: String, pos: Vector3, font_size: int, pixel_size: float, color: Color) -> Label3D:
	var label := Label3D.new()
	label.text = text
	label.font = _font_bold
	label.font_size = font_size
	label.pixel_size = pixel_size
	label.modulate = color
	label.outline_size = 18
	label.outline_modulate = Color(0.055, 0.035, 0.025, 0.98)
	label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	label.position = pos
	label.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	label.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(label)
	return label


# ── Atmosphere: slow golden dust motes drifting through the lit volume ───────

func _build_atmosphere() -> void:
	var mote := SphereMesh.new()
	mote.radius = 0.012
	mote.height = 0.024
	mote.radial_segments = 8
	mote.rings = 4
	var mote_mat := StandardMaterial3D.new()
	mote_mat.albedo_color = Color(0.95, 0.68, 0.36)
	mote_mat.roughness = 0.4
	mote_mat.emission_enabled = true
	mote_mat.emission = Color(1.0, 0.70, 0.36)
	mote_mat.emission_energy_multiplier = 2.0
	mote.material = mote_mat

	var ramp := Gradient.new()
	ramp.offsets = PackedFloat32Array([0.0, 0.18, 0.78, 1.0])
	ramp.colors = PackedColorArray([Color(1.0, 0.8, 0.5, 0.0), Color(1.0, 0.82, 0.55, 0.85), Color(1.0, 0.78, 0.5, 0.65), Color(1.0, 0.78, 0.5, 0.0)])

	var dust := CPUParticles3D.new()
	dust.name = "GoldenDust"
	dust.amount = 34
	dust.lifetime = 11.0
	dust.preprocess = 9.0
	dust.randomness = 0.9
	dust.local_coords = false
	dust.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
	dust.emission_box_extents = Vector3(5.5, 0.95, 1.4)
	dust.position = Vector3(0.0, 1.42, -0.25)
	dust.direction = Vector3(0.22, 1.0, 0.12)
	dust.spread = 42.0
	dust.gravity = Vector3(0.0, 0.015, 0.0)
	dust.initial_velocity_min = 0.03
	dust.initial_velocity_max = 0.13
	dust.scale_amount_min = 0.55
	dust.scale_amount_max = 1.4
	dust.color_ramp = ramp
	dust.mesh = mote
	add_child(dust)


# ── Hand fan ────────────────────────────────────────────────────────────────

func _build_hand() -> void:
	if _hand_root == null:
		_hand_root = Node3D.new()
		_hand_root.name = "HandAnchor"
		_hand_root.position = HAND_ANCHOR
		add_child(_hand_root)
	for old in _hand_root.get_children():
		old.queue_free()
	_cards.clear()
	_hand_ids.clear()
	_hovered = null

	var layout: Dictionary = LAYOUTS[_layout_index]
	var count := mini(int(layout["count"]), HAND_ORDER.size())
	for i in range(count):
		var card_id := String(HAND_ORDER[i])
		var info: Dictionary = CARD_INFO[card_id]
		var card = Card3D.new()
		card.name = "HandCard_%d_%s" % [i, card_id]
		_hand_root.add_child(card)
		card.configure(card_id, String(info["name"]), String(info["kind"]), _textures["card:" + card_id], _textures["card_back"], HALO_SHADER)
		_cards.append(card)
		_hand_ids.append(card_id)
	_layout_cards(_cards, layout, true)


## (Re)assigns the fan pose for however many hand cards remain (6/5/4/3/2...).
func _layout_cards(cards: Array, layout: Dictionary, snap: bool) -> void:
	var count := cards.size()
	if count == 0:
		return
	var spacing := float(layout["spacing"])
	var step_rad := deg_to_rad(float(layout["step_deg"]))
	var sag := float(layout["sag"])
	var tilt := deg_to_rad(float(layout["tilt_deg"]))
	var cup := deg_to_rad(float(layout["yaw_cup"]))
	var present_rot := Vector3(deg_to_rad(-16.0), 0.0, 0.0)
	for i in range(count):
		var card = cards[i]
		var t := float(i) - float(count - 1) * 0.5
		var rest_pos := Vector3(t * spacing, -sag * t * t, 0.0)
		var rest_rot := Vector3(tilt, -t * cup, -t * step_rad)
		var hover_rot := Vector3(lerpf(tilt, present_rot.x, 0.5), lerpf(-t * cup, 0.0, 0.6), lerpf(-t * step_rad, 0.0, 0.62))
		card.rest_position = rest_pos
		card.rest_rotation = rest_rot
		card.hover_rotation = hover_rot
		card.selected_rotation = present_rot
		if snap:
			card.snap_to_rest()


# ── HUD ─────────────────────────────────────────────────────────────────────

func _build_hud() -> void:
	_hud = Hud.new()
	_hud.name = "HudLayer"
	add_child(_hud)
	_hud.setup(_font_ui, _font_bold, _font_title)
	_hud.layout_pressed.connect(cycle_layout)
	_hud.reset_pressed.connect(reset_table)
	_hud.set_log_entries(MockData.MOCK_LOG_ENTRIES)
	_hud.set_skills(MockData.player_skills())
	_hud.skill_pressed.connect(_on_skill_button_pressed)
	_hud.skill_hover_started.connect(_on_skill_hover_started)
	_hud.skill_hover_ended.connect(_on_skill_hover_ended)


# ── R4: player skill button / mock activation ───────────────────────────────

func _reset_skill_state() -> void:
	_skill_state = "idle"
	_armed_skill_id = ""
	_used_skill_id = ""
	_skill_hover_id = ""
	for c in _cards:
		if is_instance_valid(c):
			c.set_skill_hint(false)
	if _own_seat != null and is_instance_valid(_own_seat):
		_own_seat.set_hover_focus(false)
	if _hud != null:
		_hud.reset_skill_states()
		_hud.hide_tooltip()


func _reset_weapon_state() -> void:
	_weapon_state = "idle"
	_weapon_armed_id = ""
	for c in _weapon_selected:
		if is_instance_valid(c):
			c.set_selected(false)
	_weapon_selected.clear()
	for c in _cards:
		if is_instance_valid(c):
			c.set_selected(false)
	if _own_seat != null and is_instance_valid(_own_seat):
		_own_seat.set_hover_focus(false)
	var wnode = _equip_nodes.get("you", {}).get("weapon", null)
	if wnode != null and is_instance_valid(wnode) and wnode.has_method("begin_free_flight"):
		wnode.manual_glow_target = 0.0


func _arm_weapon() -> void:
	if _play_phase != "idle" or _weapon_state == "armed":
		return
	if _skill_state != "idle":
		_reset_skill_state()
	_weapon_state = "armed"
	_weapon_armed_id = WEAPON_ACTIVE_ID
	_weapon_selected.clear()
	for c in _cards:
		c.set_selected(false)
	var wnode = _equip_nodes.get("you", {}).get("weapon", null)
	if wnode != null and is_instance_valid(wnode) and wnode.has_method("begin_free_flight"):
		wnode.manual_glow_target = 0.84
		wnode.manual_glow_color = Color(1.0, 0.74, 0.30)
	_update_hud()


func _cancel_weapon_arm() -> void:
	if _weapon_state != "armed":
		return
	_reset_weapon_state()
	_update_hud()


func _toggle_weapon_card(card) -> void:
	if _weapon_state != "armed" or card == null or not _cards.has(card):
		return
	if _weapon_selected.has(card):
		_weapon_selected.erase(card)
		card.set_selected(false)
	elif _weapon_selected.size() < 2:
		_weapon_selected.append(card)
		card.set_selected(true)
	_update_hud()


func _is_own_active_weapon_target(target: Dictionary) -> bool:
	if target.is_empty():
		return false
	if String(target.get("key", "")) != "equipment:you:weapon":
		return false
	return bool(MockData.EQUIP_INFO.get(WEAPON_ACTIVE_ID, {}).get("active_mock", false))


func _try_confirm_weapon_use() -> bool:
	if _weapon_state != "armed":
		return false
	if _weapon_selected.size() != 2:
		_update_hud()
		return false
	return _confirm_weapon_use()


func _confirm_weapon_use() -> bool:
	if _weapon_state != "armed" or _weapon_selected.size() != 2:
		return false
	var chosen: Array = []
	for c in _cards:
		if _weapon_selected.has(c) and is_instance_valid(c):
			chosen.append(c)
	if chosen.size() != 2:
		_reset_weapon_state()
		_update_hud()
		return false
	var card_a = chosen[0]
	var card_b = chosen[1]
	var xf_a: Transform3D = card_a.global_transform
	var xf_b: Transform3D = card_b.global_transform
	# reset weapon + selection visuals first (cards keep selected flag until detached)
	_reset_weapon_state()
	_play_phase = "flying"
	_play_is_weapon = true
	_playing_card = card_a
	_playing_card_b = card_b
	_playing_id = WEAPON_ACTIVE_ID
	_playing_name = "丈八蛇矛"
	_play_elapsed = 0.0
	_play_reset_remaining = PLAY_RESET_SECONDS
	_fly_from_pos = xf_a.origin
	_fly_from_basis = xf_a.basis.orthonormalized()
	_fly_from_scale = xf_a.basis.get_scale()
	_fly_to_pos = WEAPON_TARGET_POS_A
	_fly_to_basis = Basis.from_euler(Vector3(deg_to_rad(PLAY_TARGET_PITCH_DEG), 0.0, deg_to_rad(3.0)))
	_fly_to_scale = Vector3.ONE * WEAPON_TARGET_SCALE
	_fly2_from_pos = xf_b.origin
	_fly2_from_basis = xf_b.basis.orthonormalized()
	_fly2_from_scale = xf_b.basis.get_scale()
	_fly2_to_pos = WEAPON_TARGET_POS_B
	_fly2_to_basis = Basis.from_euler(Vector3(deg_to_rad(PLAY_TARGET_PITCH_DEG), 0.0, deg_to_rad(-3.0)))
	_fly2_to_scale = Vector3.ONE * WEAPON_TARGET_SCALE
	_set_hovered_info({})
	if _hovered != null and ( _hovered == card_a or _hovered == card_b):
		card_a.set_hovered(false)
		card_b.set_hovered(false)
		_hovered = null
	for c in chosen:
		c.set_selected(false)
		c.set_skill_hint(false)
		c.begin_free_flight(PLAY_DISPLAY_GLOW, Color(1.0, 0.74, 0.34))
		var idx: int = _cards.find(c)
		if idx >= 0:
			_cards.remove_at(idx)
			_hand_ids.remove_at(idx)
		_hand_root.remove_child(c)
		add_child(c)
	card_a.transform = xf_a
	card_b.transform = xf_b
	if _played_sample != null and is_instance_valid(_played_sample):
		_played_sample.visible = false
	_layout_cards(_cards, LAYOUTS[_layout_index], false)
	if _hud != null:
		_hud.append_log_entry("skill", "你 发动【丈八蛇矛】，将两张手牌当【杀】使用")
	_update_hud()
	return true


func _arm_skill(skill_id: String) -> void:
	var skill: Dictionary = MockData.player_skill(skill_id)
	if skill.is_empty() or _play_phase != "idle":
		return
	if _weapon_state != "idle":
		_reset_weapon_state()
	_skill_state = "armed"
	_armed_skill_id = skill_id
	_used_skill_id = ""
	_skill_hover_id = ""
	for c in _cards:
		c.set_selected(false)
		c.set_skill_hint(true)
	if _own_seat != null and is_instance_valid(_own_seat):
		_own_seat.set_hover_focus(true)
	_hud.set_skill_state(skill_id, "armed")
	_hud.hide_tooltip()
	_update_hud()


func _cancel_skill_arm() -> void:
	if _skill_state != "armed":
		return
	_reset_skill_state()
	_update_hud()


func _toggle_skill(skill_id: String) -> void:
	if _play_phase != "idle":
		return
	if _skill_state == "armed":
		_cancel_skill_arm()
		return
	if _skill_state == "used":
		_reset_skill_state()
	_arm_skill(skill_id)


func _activate_skill_with_card(card) -> void:
	if _skill_state != "armed" or card == null or not is_instance_valid(card):
		return
	var skill_id := _armed_skill_id
	var skill: Dictionary = MockData.player_skill(skill_id)
	if skill.is_empty():
		return
	_skill_state = "used"
	_used_skill_id = skill_id
	_armed_skill_id = ""
	_skill_hover_id = ""
	for c in _cards:
		c.set_selected(false)
		c.set_skill_hint(c == card)
	if _own_seat != null and is_instance_valid(_own_seat):
		_own_seat.set_hover_focus(true)
	_hud.set_skill_state(skill_id, "used")
	var text := ""
	if skill_id == "longdan":
		if card.card_id == "slash":
			text = "你 发动了【龙胆】，将【杀】当【闪】使用（mock）"
		elif card.card_id == "jink":
			text = "你 发动了【龙胆】，将【闪】当【杀】使用（mock）"
		else:
			text = "你 发动了【龙胆】，选择手牌【%s】完成 mock 发动" % card.display_name
	else:
		text = "你 发动了【%s】完成 mock 发动" % String(skill.get("name", skill_id))
	if _hud != null:
		_hud.append_log_entry("skill", text)
	_update_hud()


func _on_skill_button_pressed(skill_id: String) -> void:
	_toggle_skill(skill_id)


func _on_skill_hover_started(skill_id: String) -> void:
	if _play_phase != "idle":
		return
	# Deterministic --shot/--demo runs ignore the real OS pointer over the button.
	if not _live_hover and _forced_skill_tooltip_id == "":
		return
	_skill_hover_id = skill_id
	_set_hovered(null)
	_set_hovered_info({})
	if _hud != null:
		_hud.show_tooltip(MockData.tooltip_for_skill(skill_id))
		var mouse_pos := get_viewport().get_mouse_position()
		_tooltip_anchor = mouse_pos
		_hud.place_tooltip(mouse_pos)
	_update_hud()


func _on_skill_hover_ended(skill_id: String) -> void:
	if _skill_hover_id != skill_id:
		return
	_skill_hover_id = ""
	if _hud != null:
		_hud.hide_tooltip()
	_update_hud()


# ── Interaction: layout / selection / flip / confirm play ───────────────────

func cycle_layout() -> void:
	if _play_phase != "idle":
		_abort_play_demo()
	_reset_skill_state()
	_reset_weapon_state()
	_set_hovered_info({})
	_layout_index = (_layout_index + 1) % LAYOUTS.size()
	_build_hand()
	_update_hud()


func reset_table() -> void:
	if _play_phase != "idle":
		_abort_play_demo()
	_reset_skill_state()
	_reset_weapon_state()
	_set_hovered_info({})
	_layout_index = 0
	_forced_hover_index = -1
	_build_hand()
	if _hud != null:
		_hud.reset_log()
	_update_hud()


func _has_selection() -> bool:
	for c in _cards:
		if c.selected:
			return true
	return false


func _select_card(card) -> void:
	for c in _cards:
		c.set_selected(c == card)
	_update_hud()


func _clear_selection() -> void:
	for c in _cards:
		c.set_selected(false)
	_update_hud()


func _handle_left_click(card) -> void:
	if _play_phase != "idle" or card == null:
		return
	if _skill_state == "armed":
		_activate_skill_with_card(card)
		return
	if _weapon_state == "armed":
		_toggle_weapon_card(card)
		return
	if card.selected:
		card.toggle_flip()
	else:
		_select_card(card)
	_update_hud()


## Right click only confirms an already selected, face-up hand card. It never selects or flips.
func _handle_right_click(card) -> void:
	if _play_phase != "idle":
		return
	if _skill_state == "armed":
		_cancel_skill_arm()
		return
	if _weapon_state == "armed":
		_try_confirm_weapon_use()
		return
	if card == null:
		return
	if card.selected and not card.is_face_down() and not card.is_flipping():
		_confirm_play(card)
	else:
		_update_hud()


## F / Space: flip the hovered card, or the selected card when nothing is hovered. Right click is reserved for confirm.
func _handle_flip_key() -> void:
	if _play_phase != "idle" or _skill_state == "armed" or _weapon_state == "armed":
		return
	var target = _hovered
	if target == null:
		for c in _cards:
			if c.selected:
				target = c
				break
	if target != null:
		if target.toggle_flip():
			_update_hud()


func _abort_play_demo() -> void:
	if _playing_card != null and is_instance_valid(_playing_card):
		_playing_card.queue_free()
	_playing_card = null
	if _playing_card_b != null and is_instance_valid(_playing_card_b):
		_playing_card_b.queue_free()
	_playing_card_b = null
	_playing_id = ""
	_playing_name = ""
	_play_phase = "idle"
	_play_is_weapon = false
	_play_elapsed = 0.0
	_play_reset_remaining = 0.0
	if _played_sample != null and is_instance_valid(_played_sample):
		_played_sample.visible = true


func _finish_play_demo() -> void:
	if _play_phase == "idle" and _playing_card == null:
		return
	_abort_play_demo()
	_reset_skill_state()
	_reset_weapon_state()
	_build_hand()
	_update_hud()


## Mock confirm-play: detach the selected face-up card from the fan, fly it to the play zone,
## reflow the remaining hand, and keep it on display until reset (3 s timer or any click).
func _confirm_play(card) -> bool:
	if _play_phase != "idle" or card == null:
		return false
	if not card.selected or card.is_face_down() or card.is_flipping():
		return false
	var idx: int = _cards.find(card)
	if idx < 0:
		return false
	var from_xf: Transform3D = card.global_transform
	_play_phase = "flying"
	_play_is_weapon = false
	_playing_card = card
	_playing_card_b = null
	_playing_id = card.card_id
	_playing_name = card.display_name
	_play_elapsed = 0.0
	_play_reset_remaining = PLAY_RESET_SECONDS
	_fly_from_pos = from_xf.origin
	_fly_from_basis = from_xf.basis.orthonormalized()
	_fly_from_scale = from_xf.basis.get_scale()
	_fly_to_pos = PLAY_TARGET_POS
	_fly_to_basis = Basis.from_euler(Vector3(deg_to_rad(PLAY_TARGET_PITCH_DEG), 0.0, 0.0))
	_fly_to_scale = Vector3.ONE * PLAY_TARGET_SCALE
	if _hovered == card:
		card.set_hovered(false)
		_hovered = null
	_set_hovered_info({})
	_hand_root.remove_child(card)
	add_child(card)
	card.transform = from_xf
	card.begin_free_flight(PLAY_DISPLAY_GLOW, Color(1.0, 0.74, 0.34))
	_cards.remove_at(idx)
	_hand_ids.remove_at(idx)
	if _played_sample != null and is_instance_valid(_played_sample):
		_played_sample.visible = false
	_layout_cards(_cards, LAYOUTS[_layout_index], false)
	if _hud != null:
		_hud.append_log_entry("use", "你 使用了【%s】" % _playing_name)
	_update_hud()
	return true


func _advance_play_demo(delta: float) -> void:
	if _play_phase == "idle":
		return
	_play_reset_remaining -= delta
	var card = _playing_card
	if card == null or not is_instance_valid(card):
		_abort_play_demo()
		return
	if _play_phase == "flying":
		_play_elapsed += delta
		var p := clampf(_play_elapsed / PLAY_FLIGHT_TIME, 0.0, 1.0)
		var e := p * p * (3.0 - 2.0 * p)
		var pos := _fly_from_pos.lerp(_fly_to_pos, e)
		var arc := sin(e * PI)
		pos.y += arc * PLAY_FLIGHT_ARC
		pos.z += arc * PLAY_FLIGHT_Z_ARC
		var basis := _fly_from_basis.slerp(_fly_to_basis, e)
		var scl := _fly_from_scale.lerp(_fly_to_scale, e)
		card.transform = Transform3D(basis.scaled(scl), pos)
		if _playing_card_b != null and is_instance_valid(_playing_card_b):
			var pos_b := _fly2_from_pos.lerp(_fly2_to_pos, e)
			var arc_b := sin(e * PI)
			pos_b.y += arc_b * (PLAY_FLIGHT_ARC + 0.12)
			pos_b.z += arc_b * PLAY_FLIGHT_Z_ARC
			var basis_b := _fly2_from_basis.slerp(_fly2_to_basis, e)
			var scl_b := _fly2_from_scale.lerp(_fly2_to_scale, e)
			_playing_card_b.transform = Transform3D(basis_b.scaled(scl_b), pos_b)
		if p >= 1.0:
			_play_phase = "shown"
	if _play_phase == "shown":
		var bob_basis := Basis(Vector3(0.0, 1.0, 0.0), sin(_time * 0.9) * 0.045) * Basis(Vector3(0.0, 0.0, 1.0), sin(_time * 1.3) * 0.012) * _fly_to_basis
		card.transform = Transform3D(bob_basis.scaled(_fly_to_scale), _fly_to_pos + Vector3(0.0, sin(_time * 2.0) * 0.035, 0.0))
		if _playing_card_b != null and is_instance_valid(_playing_card_b):
			var bob_basis_b := Basis(Vector3(0.0, 1.0, 0.0), sin(_time * 0.9 + 0.7) * 0.045) * Basis(Vector3(0.0, 0.0, 1.0), sin(_time * 1.3 + 0.5) * 0.012) * _fly2_to_basis
			_playing_card_b.transform = Transform3D(bob_basis_b.scaled(_fly2_to_scale), _fly2_to_pos + Vector3(0.0, sin(_time * 2.0 + 0.6) * 0.035, 0.0))
	if _play_reset_remaining <= 0.0:
		_finish_play_demo()


func _set_hovered(card) -> void:
	if card == _hovered:
		return
	if _hovered != null and is_instance_valid(_hovered):
		_hovered.set_hovered(false)
	_hovered = card
	if _hovered != null:
		_hovered.set_hovered(true)
	_update_hud()


# ── Hover information targets ───────────────────────────────────────────────

func _info_payload(target: Dictionary) -> Dictionary:
	if target.is_empty():
		return {}
	match String(target.get("category", "")):
		"general":
			return MockData.tooltip_for_general(String(target["player"]))
		"equipment", "slot":
			return MockData.tooltip_for_slot(String(target["player"]), String(target["slot"]))
		"judgment":
			return MockData.tooltip_for_judgment(String(target["player"]), String(target["card"]))
		"hand":
			var hand_player := String(target["player"])
			var hand_count := int(MockData.MOCK_LOADOUTS[hand_player].get("hand_count", 0))
			return MockData.tooltip_for_hand(hand_player, hand_count)
	return {}


func _apply_info_focus(target: Dictionary, enabled: bool) -> void:
	if target.is_empty():
		return
	var node = target.get("node")
	if node == null or not is_instance_valid(node):
		return
	var category := String(target["category"])
	if category == "equipment" or category == "judgment" or category == "hand":
		if node.has_method("begin_free_flight"):
			var armed_own_weapon: bool = _weapon_state == "armed" and String(target.get("key", "")) == "equipment:you:weapon"
			if armed_own_weapon:
				node.manual_glow_target = 0.84
				node.manual_glow_color = Color(1.0, 0.74, 0.30)
			else:
				node.manual_glow_target = 0.46 if enabled else 0.0
				node.manual_glow_color = Color(1.0, 0.90, 0.68)
	elif category == "general":
		if node.has_method("set_hover_focus"):
			node.set_hover_focus(enabled)


func _set_hovered_info(target: Dictionary) -> void:
	var new_key := String(target.get("key", ""))
	var old_key := String(_hovered_info.get("key", ""))
	if new_key == old_key:
		return
	if not _hovered_info.is_empty():
		_apply_info_focus(_hovered_info, false)
	_hovered_info = target
	if _hovered_info.is_empty():
		if _hud != null:
			_hud.hide_tooltip()
	else:
		_apply_info_focus(_hovered_info, true)
		if _hud != null:
			_hud.show_tooltip(_info_payload(_hovered_info))
	_update_hud()


func _update_hud() -> void:
	if _hud == null:
		return
	var layout: Dictionary = LAYOUTS[_layout_index]
	var note := ""
	if _play_phase != "idle":
		note = "丈八蛇矛 · 当【杀】（mock）" if _play_is_weapon else "已出牌【%s】" % _playing_name
	elif _weapon_state == "armed":
		note = "丈八蛇矛 · 选牌 %d/2" % _weapon_selected.size()
	elif _skill_state == "armed":
		var armed: Dictionary = MockData.player_skill(_armed_skill_id)
		note = "%s · 待选牌" % String(armed.get("name", ""))
	elif _skill_state == "used":
		var used: Dictionary = MockData.player_skill(_used_skill_id)
		note = "%s · 已发动（mock）" % String(used.get("name", ""))
	_hud.set_status(_layout_index, LAYOUTS.size(), String(layout["title"]), _cards.size(), note)
	if _play_phase != "idle":
		if _play_is_weapon:
			_hud.set_hint("已发动【丈八蛇矛】  ·  两张手牌当【杀】飞入出牌区（mock）  ·  3 秒后自动复位  ·  点击任意处立即复位", "play")
		else:
			_hud.set_hint("已确认出牌【%s】  ·  飞入出牌区展示  ·  3 秒后自动复位  ·  点击任意处立即复位" % _playing_name, "play")
		return
	if _weapon_state == "armed":
		var need := 2 - _weapon_selected.size()
		if need > 0:
			_hud.set_hint("【丈八蛇矛】请选择 2 张手牌当【杀】使用  ·  已选 %d/2  ·  还需选 %d 张  ·  Esc 或再点武器取消" % [_weapon_selected.size(), need], "skill")
		else:
			_hud.set_hint("【丈八蛇矛】已选 2/2 张手牌  ·  右键确认发动（mock）当【杀】使用  ·  Esc 或点选牌重选", "skill")
		return
	if _skill_hover_id != "":
		var hovered_skill: Dictionary = MockData.player_skill(_skill_hover_id)
		_hud.set_hint("正在查看【%s】  ·  点击按钮或按 Q 发动（mock）" % String(hovered_skill.get("name", "")), "hover")
		return
	if _skill_state == "armed":
		var armed_skill: Dictionary = MockData.player_skill(_armed_skill_id)
		_hud.set_hint("【%s】待发动  ·  请选择一张手牌（左键点牌完成 mock 发动）  ·  右键 / Esc 取消" % String(armed_skill.get("name", "")), "skill")
		return
	if not _hovered_info.is_empty():
		var payload := _info_payload(_hovered_info)
		_hud.set_hint("正在查看【%s】  ·  移开鼠标即可收起提示" % String(payload.get("title", "")), "hover")
		return
	var focus = _hovered
	if focus == null:
		for c in _cards:
			if c.selected:
				focus = c
				break
	if focus == null:
		if _skill_state == "used":
			var used_skill: Dictionary = MockData.player_skill(_used_skill_id)
			_hud.set_hint("【%s】已发动（mock）  ·  手牌操作照常  ·  重置牌桌恢复初始状态" % String(used_skill.get("name", "")), "skill")
		else:
			_hud.set_hint(Hud.IDLE_HINT, "idle")
		return
	var label := "【%s】" % focus.display_name
	if focus.selected:
		if focus.is_face_down():
			_hud.set_hint("%s 已翻至背面  ·  再点一次翻回正面  ·  右键不能出牌" % label, "flip")
		else:
			_hud.set_hint("%s 已选中并提起  ·  右键确认出牌  ·  再点一次翻面" % label, "selected")
	else:
		if focus.is_face_down():
			_hud.set_hint("%s 背面朝上  ·  左键选中  ·  选中后再点翻回正面" % label, "hover")
		elif _has_selection():
			_hud.set_hint("%s  ·  左键改为选中  ·  右键仅确认已选中的牌" % label, "hover")
		else:
			_hud.set_hint("%s  ·  左键选中并提起  ·  右键确认出牌" % label, "hover")


## Ray vs. oriented hand card plane (local z = 0), then rectangle bounds. Nearest hit wins.
func _pick_card(screen_pos: Vector2) -> Variant:
	if _cam == null:
		return null
	var origin := _cam.project_ray_origin(screen_pos)
	var dir := _cam.project_ray_normal(screen_pos)
	var best = null
	var best_t := INF
	for card in _cards:
		var inv: Transform3D = card.global_transform.affine_inverse()
		var o: Vector3 = inv * origin
		var d: Vector3 = inv.basis * dir
		if absf(d.z) < 0.000001:
			continue
		var t := -o.z / d.z
		if t <= 0.0:
			continue
		var p := o + d * t
		if absf(p.x) <= 0.5 and absf(p.y) <= 0.7025 and t < best_t:
			best_t = t
			best = card
	return best


## Ray vs. a node's oriented bounding box (node local space). Returns hit distance or -1.
func _ray_hits_obb(origin: Vector3, dir: Vector3, xf: Transform3D, half: Vector3, center := Vector3.ZERO) -> float:
	var inv: Transform3D = xf.affine_inverse()
	var o: Vector3 = (inv * origin) - center
	var d: Vector3 = inv.basis * dir
	var tmin := -INF
	var tmax := INF
	for axis in range(3):
		var oa: float = o[axis]
		var da: float = d[axis]
		var ha: float = half[axis]
		if absf(da) < 0.0000001:
			if oa < -ha or oa > ha:
				return -1.0
		else:
			var t1 := (-ha - oa) / da
			var t2 := (ha - oa) / da
			if t1 > t2:
				var tmp := t1
				t1 = t2
				t2 = tmp
			tmin = maxf(tmin, t1)
			tmax = minf(tmax, t2)
			if tmin > tmax:
				return -1.0
	if tmax < 0.0:
		return -1.0
	return tmin if tmin >= 0.0 else tmax


func _pick_info_target(screen_pos: Vector2) -> Dictionary:
	if _cam == null:
		return {}
	return _pick_info_target_from_ray(_cam.project_ray_origin(screen_pos), _cam.project_ray_normal(screen_pos))


func _pick_info_target_from_ray(origin: Vector3, dir: Vector3) -> Dictionary:
	var best_general: Dictionary = {}
	var best_general_t := INF
	var best_item: Dictionary = {}
	var best_item_t := INF
	for target in _info_targets:
		var node = target["node"]
		if node == null or not is_instance_valid(node):
			continue
		var half: Vector3 = target["half"]
		var center: Vector3 = target["center"]
		var t := _ray_hits_obb(origin, dir, node.global_transform, half, center)
		if t < 0.0:
			continue
		# R3: overlay cards (judgment / equipment / hand backs) sit in front of the standee and win over its body box.
		if String(target["category"]) == "general":
			if t < best_general_t:
				best_general_t = t
				best_general = target
		elif t < best_item_t:
			best_item_t = t
			best_item = target
	return best_item if not best_item.is_empty() else best_general


func _find_info_target(key: String) -> Dictionary:
	for target in _info_targets:
		if String(target["key"]) == key:
			return target
	return {}


func _info_screen_point(target: Dictionary) -> Vector2:
	var node = target["node"]
	var center_local: Vector3 = target["center"]
	var world: Vector3 = node.global_transform * center_local
	return _cam.unproject_position(world)


func _update_hover() -> void:
	if _play_phase != "idle":
		_set_hovered(null)
		_set_hovered_info({})
		return
	if not _live_hover:
		if _forced_skill_tooltip_id != "":
			_set_hovered(null)
			_set_hovered_info({})
			if _skill_hover_id != _forced_skill_tooltip_id:
				_skill_hover_id = _forced_skill_tooltip_id
				_hud.show_tooltip(MockData.tooltip_for_skill(_skill_hover_id))
				_update_hud()
			_tooltip_anchor = _hud.skill_button_center(_skill_hover_id) + _forced_tooltip_offset
			_hud.place_tooltip(_tooltip_anchor)
			return
		if _forced_hover_index >= 0 and _forced_hover_index < _cards.size():
			_set_hovered_info({})
			_set_hovered(_cards[_forced_hover_index])
		elif _forced_info_key != "":
			_set_hovered(null)
			var forced_target := _find_info_target(_forced_info_key)
			_set_hovered_info(forced_target)
			if not _hovered_info.is_empty():
				_tooltip_anchor = _info_screen_point(_hovered_info) + _forced_tooltip_offset
				_hud.place_tooltip(_tooltip_anchor)
		return
	var mouse_pos := get_viewport().get_mouse_position()
	if get_viewport().gui_get_hovered_control() != null:
		_set_hovered(null)
		if _skill_hover_id != "":
			_tooltip_anchor = mouse_pos
			_hud.place_tooltip(mouse_pos)
		else:
			_set_hovered_info({})
		return
	if _skill_hover_id != "":
		_skill_hover_id = ""
		_hud.hide_tooltip()
	var card = _pick_card(mouse_pos)
	if card != null:
		_set_hovered_info({})
		_set_hovered(card)
		return
	_set_hovered(null)
	var target_live := _pick_info_target(mouse_pos)
	_set_hovered_info(target_live)
	if not _hovered_info.is_empty():
		_tooltip_anchor = mouse_pos
		_hud.place_tooltip(mouse_pos)


func _unhandled_input(event: InputEvent) -> void:
	if _selftest or _shot_path != "":
		return
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if not mb.pressed:
			return
		if mb.button_index != MOUSE_BUTTON_LEFT and mb.button_index != MOUSE_BUTTON_RIGHT:
			return
		if _play_phase != "idle":
			_finish_play_demo()
			get_viewport().set_input_as_handled()
			return
		if _skill_state == "armed":
			if mb.button_index == MOUSE_BUTTON_RIGHT:
				_cancel_skill_arm()
			elif mb.button_index == MOUSE_BUTTON_LEFT:
				var skill_target = _pick_card(mb.position)
				if skill_target != null:
					_activate_skill_with_card(skill_target)
			get_viewport().set_input_as_handled()
			return
		if _weapon_state == "armed":
			if mb.button_index == MOUSE_BUTTON_RIGHT:
				_try_confirm_weapon_use()
			elif mb.button_index == MOUSE_BUTTON_LEFT:
				var wt = _pick_card(mb.position)
				if wt != null:
					_toggle_weapon_card(wt)
				else:
					var winfo := _pick_info_target(mb.position)
					if _is_own_active_weapon_target(winfo):
						_cancel_weapon_arm()
			get_viewport().set_input_as_handled()
			return
		if mb.button_index == MOUSE_BUTTON_LEFT:
			var target = _pick_card(mb.position)
			if target != null:
				_set_hovered_info({})
				_set_hovered(target)
				_handle_left_click(target)
			else:
				var left_info := _pick_info_target(mb.position)
				if _is_own_active_weapon_target(left_info):
					_arm_weapon()
				else:
					_clear_selection()
			get_viewport().set_input_as_handled()
		elif mb.button_index == MOUSE_BUTTON_RIGHT:
			var target_r = _pick_card(mb.position)
			if target_r != null:
				_set_hovered_info({})
				_set_hovered(target_r)
				_handle_right_click(target_r)
			get_viewport().set_input_as_handled()
	elif event is InputEventKey:
		var key := event as InputEventKey
		if not key.pressed or key.echo:
			return
		if _play_phase != "idle":
			match key.keycode:
				KEY_L:
					cycle_layout()
				KEY_R, KEY_ESCAPE, KEY_SPACE, KEY_ENTER:
					_finish_play_demo()
				_:
					pass
			get_viewport().set_input_as_handled()
			return
		if key.keycode == KEY_Q:
			_toggle_skill("longdan")
			get_viewport().set_input_as_handled()
			return
		if key.keycode == KEY_ESCAPE:
			if _weapon_state == "armed":
				_cancel_weapon_arm()
			elif _skill_state == "armed":
				_cancel_skill_arm()
			elif _skill_state == "used":
				_reset_skill_state()
				_update_hud()
			else:
				_clear_selection()
			get_viewport().set_input_as_handled()
			return
		match key.keycode:
			KEY_L:
				cycle_layout()
				get_viewport().set_input_as_handled()
			KEY_R:
				reset_table()
				get_viewport().set_input_as_handled()
			KEY_F, KEY_SPACE:
				if _skill_state == "idle" and _weapon_state == "idle":
					_handle_flip_key()
				get_viewport().set_input_as_handled()


# ── Frame loop ──────────────────────────────────────────────────────────────

func _process(delta: float) -> void:
	_time += delta
	if _play_phase != "idle":
		_advance_play_demo(delta)
	_update_camera(delta)
	_update_hover()
	for seat in _seats:
		if is_instance_valid(seat):
			seat.face_camera(_cam.global_position, delta)

	if _shot_path != "" and not _shot_saved and not _selftest:
		_shot_elapsed += delta
		if _shot_elapsed >= _shot_delay:
			_shot_saved = true
			await _capture_screenshot()


func _update_camera(delta: float) -> void:
	var norm := Vector2.ZERO
	if _live_hover:
		var view_size := get_viewport().get_visible_rect().size
		if view_size.x > 1.0 and view_size.y > 1.0:
			var mouse_pos := get_viewport().get_mouse_position()
			norm = ((mouse_pos / view_size) - Vector2(0.5, 0.5)) * 2.0
			norm = Vector2(clampf(norm.x, -1.0, 1.0), clampf(norm.y, -1.0, 1.0))
	_parallax = _parallax.lerp(norm, 1.0 - exp(-3.0 * delta))
	_cam.position = CAM_BASE_POS + Vector3(_parallax.x * 0.38, -_parallax.y * 0.16, 0.0)
	_cam.look_at(CAM_TARGET, Vector3.UP)


func _capture_screenshot() -> void:
	await RenderingServer.frame_post_draw
	var img := get_viewport().get_texture().get_image()
	if img == null:
		push_error("Screenshot failed: viewport image unavailable")
		get_tree().quit(1)
		return
	var abs_path := _shot_path
	if abs_path.begins_with("res://") or abs_path.begins_with("user://"):
		abs_path = ProjectSettings.globalize_path(abs_path)
	var dir := abs_path.get_base_dir()
	if dir != "":
		DirAccess.make_dir_recursive_absolute(dir)
	var err := img.save_png(abs_path)
	if err != OK:
		push_error("Screenshot save failed (%d): %s" % [err, abs_path])
		get_tree().quit(1)
		return
	print("SHOT_SAVED %s %dx%d" % [abs_path, img.get_width(), img.get_height()])
	get_tree().quit(0)


# ── Deterministic demo poses (for screenshots / manual inspection) ───────────

func _apply_demo() -> void:
	match _demo:
		"", "default":
			pass
		"hover":
			_forced_hover_index = 3
		"select":
			_select_card(_cards[3])
		"flip":
			_select_card(_cards[3])
			_cards[3].toggle_flip()
		"play":
			_select_card(_cards[3])
			_handle_right_click(_cards[3])
		"logpanel":
			pass
		"skill_armed":
			_toggle_skill("longdan")
		"skill_used":
			_toggle_skill("longdan")
			_activate_skill_with_card(_cards[0])
		"weapon_armed":
			_arm_weapon()
		"weapon_one":
			_arm_weapon()
			_toggle_weapon_card(_cards[0])
		"weapon_used":
			_arm_weapon()
			_toggle_weapon_card(_cards[0])
			_toggle_weapon_card(_cards[1])
			_confirm_weapon_use()
		"layout2":
			_layout_index = 1
			_build_hand()
		"layout3":
			_layout_index = 2
			_build_hand()
		_:
			if _demo.begins_with("hover:"):
				_forced_hover_index = clampi(int(_demo.get_slice(":", 1)), 0, _cards.size() - 1)
			elif _demo.begins_with("tooltip:skill:"):
				_forced_skill_tooltip_id = _demo.substr(14)
				_forced_tooltip_offset = Vector2(96.0, -120.0)
			elif _demo.begins_with("tooltip:"):
				_forced_info_key = _demo.substr(8)
				# Deterministic anchors for the evidence screenshots: card beside the hovered target, clear of the hand fan.
				match _forced_info_key:
					"general:caocao":
						_forced_tooltip_offset = Vector2(150.0, 8.0)
					"general:you":
						_forced_tooltip_offset = Vector2(106.0, 8.0)
					"equipment:caocao:weapon":
						_forced_tooltip_offset = Vector2(150.0, 18.0)
					"equipment:you:weapon":
						_forced_tooltip_offset = Vector2(26.0, -95.0)
					"judgment:you:supply_shortage":
						_forced_tooltip_offset = Vector2(-130.0, -6.0)
					"judgment:caocao:lightning":
						_forced_tooltip_offset = Vector2(40.0, -40.0)
					"hand:caocao:0":
						_forced_tooltip_offset = Vector2(110.0, -34.0)
					_:
						_forced_tooltip_offset = Vector2(26.0, 18.0)
			else:
				push_warning("Unknown --demo=%s" % _demo)


## Selftest helper: project with the intended 1600x900 aspect even when headless reports a square dummy viewport.
func _project_view_point(world: Vector3) -> Vector2:
	var basis := _cam.global_transform.basis
	var d := world - _cam.position
	var depth := d.dot(-basis.z)
	if depth <= 0.001:
		return Vector2(-99999.0, -99999.0)
	var tv := tan(deg_to_rad(_cam.fov) * 0.5)
	var th := tv * 1600.0 / 900.0
	var x := d.dot(basis.x)
	var y := d.dot(basis.y)
	return Vector2((x / (depth * th) * 0.5 + 0.5) * 1600.0, (0.5 - y / (depth * tv) * 0.5) * 900.0)


func _card_screen_bbox(card) -> Rect2:
	var node: Node3D = card
	var min_x := INF
	var min_y := INF
	var max_x := -INF
	var max_y := -INF
	for sx in [-0.5, 0.5]:
		for sy in [-0.7025, 0.7025]:
			var p := _project_view_point(node.global_transform * Vector3(float(sx), float(sy), 0.0))
			min_x = minf(min_x, p.x)
			min_y = minf(min_y, p.y)
			max_x = maxf(max_x, p.x)
			max_y = maxf(max_y, p.y)
	return Rect2(min_x, min_y, max_x - min_x, max_y - min_y)


func _pick_target_for_test(key: String) -> Dictionary:
	var target := _find_info_target(key)
	if target.is_empty():
		return {}
	var node = target["node"]
	var center_world: Vector3 = node.global_transform * (target["center"] as Vector3)
	var origin: Vector3 = _cam.global_position
	return _pick_info_target_from_ray(origin, (center_world - origin).normalized())


# ── Built-in self-test ──────────────────────────────────────────────────────

func _expect(condition: bool, message: String) -> void:
	_test_checks += 1
	if condition:
		print("  ok   %s" % message)
	else:
		_test_failures.append(message)
		print("  FAIL %s" % message)


func _tooltip_section_text(payload: Dictionary, index: int = 0) -> String:
	var sections: Array = payload.get("sections", [])
	if index < 0 or index >= sections.size():
		return ""
	return String(sections[index].get("text", ""))


func _tooltip_headings(payload: Dictionary) -> String:
	var joined := ""
	for section in payload.get("sections", []):
		if joined != "":
			joined += "|"
		joined += String(section.get("heading", ""))
	return joined


func _count_face_labels(card) -> int:
	var n := 0
	for child in card._flipper.get_children():
		if child is Label3D:
			n += 1
	return n


func _run_selftest() -> void:
	print("SELFTEST R3 start")
	# ── Content + assets ───────────────────────────────────────────────────
	_expect(_cards.size() == 6 and _hand_ids.size() == 6, "default layout builds 6 hand cards")
	_expect(_layouts_ok(), "layout table counts are 6 / 4 / 3")
	_expect(_textures.get("card_back") != null, "card-back texture loaded")
	for c in _cards:
		_expect(c._face_mat.albedo_texture != null, "face texture loaded: %s" % c.card_id)
	_expect(_seats.size() == 4 and _own_seat != null and is_instance_valid(_own_seat), "four standees exist: own general + three opponents")
	for seat in _seats:
		_expect(seat._portrait_mat.albedo_texture != null, "portrait texture loaded: %s" % seat.name)
	for equip_id in MockData.EQUIP_INFO.keys():
		_expect(_textures.get("card:" + String(equip_id)) != null, "equipment face loaded: %s" % String(equip_id))
	_expect(_textures.get("card:indulgence") != null and _textures.get("card:lightning") != null, "judgment faces loaded: indulgence + lightning")
	_expect(_textures.get("placeholder:supply_shortage") != null, "procedural placeholder texture generated for 兵粮寸断")

	# ── R3 #1: own general directly in the bottom-left corner, clear of the hand ──
	var own_chest: Vector2 = _project_view_point(_own_seat.global_transform * Vector3(0.0, 1.0, 0.0))
	var own_feet: Vector2 = _project_view_point(_own_seat.global_transform * Vector3(0.0, 0.02, 0.75))
	var hand_left_center: Vector2 = _project_view_point(_cards[0].global_position)
	_expect(own_chest.x < 250.0 and own_chest.y > 520.0, "own Zhao Yun sits in the lower-left region (chest screen=%s)" % str(own_chest))
	_expect(own_chest.x < hand_left_center.x - 160.0 and own_feet.y >= hand_left_center.y - 80.0, "own standee is left of and bottom-aligned with the hand fan (own feet=%s, hand[0]=%s)" % [str(own_feet), str(hand_left_center)])
	_expect(OWN_SEAT["pos"] == Vector3(-4.0, 0.0, 2.7) and is_equal_approx(float(OWN_SEAT["scale"]), 0.62), "own seat uses bottom-left placement (-4.0, 0, 2.7) scale .62")
	_expect(String(_pick_target_for_test("general:you").get("key", "")) == "general:you", "own bottom-left standee still hover-pickable (ray from camera to chest)")

	# ── R3 #2: opponents have only overlaid cards, no racks / plates / reserved empty slots ──
	for player_id in OPPONENT_IDS:
		var pid := String(player_id)
		var seat: Node3D = _seats_by_id[pid]
		_expect(_zone_root.get_node_or_null("EquipRack_" + pid) == null and _zone_root.get_node_or_null("JudgmentRack_" + pid) == null, "no old rack nodes for %s" % pid)
		var j_root = seat.get_node_or_null("JudgmentOverlay_" + pid)
		var e_root = seat.get_node_or_null("EquipOverlay_" + pid)
		var h_root = seat.get_node_or_null("HandFan_" + pid)
		_expect(j_root != null and j_root.get_parent() == seat and e_root != null and e_root.get_parent() == seat and h_root != null and h_root.get_parent() == seat, "%s overlays are children of its standee (judgment/equip/hand)" % pid)
		var loadout: Dictionary = MockData.MOCK_LOADOUTS[pid]
		var judgments: Array = loadout["judgments"]
		# judgment: top edge / above head
		var jnodes: Array = _judgment_nodes[pid]
		_expect(jnodes.size() == judgments.size(), "%s judgment overlays count=%d matches mock list" % [pid, jnodes.size()])
		for jnode in jnodes:
			_expect(jnode.position.y > 2.5 and absf(jnode.position.x) <= 0.55 and jnode.position.z > 0.18, "%s judgment [%s] sits at top edge in front (local=%s)" % [pid, jnode.card_id, str(jnode.position)])
		# equipment: lower-left front, only filled slots exist
		var equipment: Dictionary = loadout["equipment"]
		var filled: Array = []
		for slot in MockData.EQUIP_SLOT_ORDER:
			if String(equipment.get(String(slot), "")) != "":
				filled.append(String(slot))
		var enodes: Dictionary = _equip_nodes[pid]
		_expect(enodes.size() == filled.size() and not enodes.has("") and enodes.keys().size() == filled.size(), "%s equipment overlay exposes only %d real equipped card(s), no empty slot placeholders" % [pid, filled.size()])
		for slot in filled:
			var enode = enodes[slot]
			_expect(enode.has_method("toggle_flip") and enode.position.x < -0.2 and enode.position.y < 1.0 and enode.position.y > 0.0 and enode.position.z > 0.18, "%s equipment %s is a Card3D at lower-left front (local=%s)" % [pid, slot, str(enode.position)])
		# hand fan: face-down real card backs, lower-right, mock count
		var expected_hand: int = int(loadout["hand_count"])
		var hnodes: Array = _hand_fan_nodes[pid]
		_expect(hnodes.size() == expected_hand, "%s hand fan shows %d face-down cards" % [pid, expected_hand])
		var fan_ok := true
		for hnode in hnodes:
			if not hnode.has_method("toggle_flip") or hnode._face_mat.albedo_texture != _textures["card_back"] or hnode._back_mat.albedo_texture != _textures["card_back"]:
				fan_ok = false
			if hnode.position.x < -0.05 or hnode.position.y > 0.8 or hnode.position.z < 0.18:
				fan_ok = false
		_expect(fan_ok, "%s hand fan uses real card-back texture and sits at lower-right front" % pid)
		var hand_tag = h_root.get_node_or_null("HandCountTag")
		_expect(hand_tag != null and String(hand_tag.text) == "%d 张" % expected_hand, "%s hand fan shows count tag '%d 张'" % [pid, expected_hand])
	_expect(int(MockData.MOCK_LOADOUTS["zhugeliang"]["hand_count"]) == 4 and int(MockData.MOCK_LOADOUTS["caocao"]["hand_count"]) == 3 and int(MockData.MOCK_LOADOUTS["zhouyu"]["hand_count"]) == 5, "opponent hand counts are distinguishable: 4 / 3 / 5")
	_expect((_judgment_nodes["caocao"] as Array).size() == 2 and (_equip_nodes["caocao"] as Dictionary).size() == 2, "Cao Cao mock: 2 judgments + 2 equipped cards")
	_expect((_judgment_nodes["zhugeliang"] as Array).size() == 1 and (_equip_nodes["zhugeliang"] as Dictionary).size() == 1 and (_judgment_nodes["zhouyu"] as Array).size() == 1 and (_equip_nodes["zhouyu"] as Dictionary).size() == 1, "Zhuge Liang / Zhou Yu mock: 1 judgment + 1 equipped card each")
	# R4 clarification: judgments are TAPPED 90 deg (long edge horizontal) then laid side-by-side, no overlap/fan.
	var opp_tap_width: float = 1.405 * OPP_JUDGE_SCALE
	var tap_ok := true
	for pid3 in OPPONENT_IDS:
		var row: Array = _judgment_nodes[String(pid3)]
		var sum_x := 0.0
		for idx in range(row.size()):
			var j = row[idx]
			sum_x += j.position.x
			if absf(j.rotation.x) > 0.0001 or absf(j.rotation.y) > 0.0001 or absf(absf(j.rotation.z) - PI * 0.5) > 0.002:
				tap_ok = false
			if idx > 0:
				var prev = row[idx - 1]
				if absf(j.position.y - prev.position.y) > 0.0001 or absf(j.position.z - prev.position.z) > 0.0001:
					tap_ok = false
				if (j.position.x - prev.position.x) < opp_tap_width + 0.15:
					tap_ok = false
		if row.size() > 0 and absf(sum_x / float(row.size())) > 0.001:
			tap_ok = false
	_expect(tap_ok, "all opponent judgments are tapped ~90deg (|rotation.z|=90deg), same y/z, centered row, spacing >= rotated width %.3f + 0.15" % opp_tap_width)
	var cc_j0 = _judgment_nodes["caocao"][0]
	var cc_j1 = _judgment_nodes["caocao"][1]
	var cc_gap_local: float = (cc_j1.position.x - cc_j0.position.x) - opp_tap_width
	_expect(cc_j0.position.x < cc_j1.position.x and absf((cc_j1.position.x - cc_j0.position.x) - OPP_JUDGE_SPACING) < 0.0001 and cc_gap_local >= 0.19 and absf(rad_to_deg(cc_j0.rotation.z) + 90.0) < 0.01, "two Cao Cao judgments tapped -90deg: centers x=%.2f/%.2f, rotated-width gap %.3f local (>0)" % [cc_j0.position.x, cc_j1.position.x, cc_gap_local])
	var cc_bb0: Rect2 = _card_screen_bbox(cc_j0)
	var cc_bb1: Rect2 = _card_screen_bbox(cc_j1)
	var cc_gap_px: float = cc_bb1.position.x - cc_bb0.end.x
	_expect(cc_gap_px >= 4.0 and absf(cc_bb0.position.y - cc_bb1.position.y) < 5.0, "Cao Cao's two tapped judgments are separated on screen (projected gap %.1fpx, top-y persp slope %.2fpx)" % [cc_gap_px, absf(cc_bb0.position.y - cc_bb1.position.y)])
	_expect(cc_bb0.size.x > cc_bb0.size.y * 1.12 and cc_bb1.size.x > cc_bb1.size.y * 1.12, "both tapped Cao Cao judgments visibly read as landscape (projected %.1fx%.1f / %.1fx%.1f px)" % [cc_bb0.size.x, cc_bb0.size.y, cc_bb1.size.x, cc_bb1.size.y])
	_expect(cc_bb0.position.x >= 0.0 and cc_bb1.end.x <= 1228.0 and cc_bb0.size.x > 30.0, "both tapped Cao Cao judgment faces fit fully inside the table area and are readable")
	# Own bottom-right judgment tray: both cards also tapped 90deg, spaced on a widened plate.
	var own_row: Array = _judgment_nodes["you"]
	var own_tap_width: float = 1.405 * OWN_JUDGMENT_SCALE
	var own_flat: bool = own_row.size() == 2
	if own_flat:
		for idx2 in range(own_row.size()):
			var oj = own_row[idx2]
			if absf(oj.rotation.x) > 0.0001 or absf(oj.rotation.y) > 0.0001 or absf(absf(oj.rotation.z) - PI * 0.5) > 0.002:
				own_flat = false
			if idx2 > 0:
				if absf(oj.position.y - own_row[idx2 - 1].position.y) > 0.0001 or absf(oj.position.z - own_row[idx2 - 1].position.z) > 0.0001:
					own_flat = false
				if (oj.position.x - own_row[idx2 - 1].position.x) < own_tap_width + 0.15:
					own_flat = false
		if absf(own_row[0].position.x + own_row[1].position.x) > 0.001:
			own_flat = false
	_expect(own_flat, "own judgment tray: two cards tapped ~90deg at same y/z, centered, spacing %.2f leaves %.3f local gap over rotated width %.3f" % [OWN_JUDGMENT_SPACING, OWN_JUDGMENT_SPACING - own_tap_width, own_tap_width])
	var own_bb0: Rect2 = _card_screen_bbox(own_row[0])
	var own_bb1: Rect2 = _card_screen_bbox(own_row[1])
	var own_gap_px: float = own_bb1.position.x - own_bb0.end.x
	_expect(own_gap_px >= 2.0 and absf(own_bb0.position.y - own_bb1.position.y) < 12.0, "own tapped 乐不思蜀 + 兵粮寸断 do not overlap on screen (projected gap %.1fpx, same tilted tray plane)" % own_gap_px)
	_expect(own_bb0.size.x > own_bb0.size.y * 1.08 and own_bb1.size.x > own_bb1.size.y * 1.08 and absf(rad_to_deg(own_row[0].rotation.z) + 90.0) < 0.01, "own judgment faces visibly read as landscape taps (%.1fx%.1f / %.1fx%.1f px, roll -90deg)" % [own_bb0.size.x, own_bb0.size.y, own_bb1.size.x, own_bb1.size.y])

	_expect(_equip_nodes["you"].size() == 4 and _equip_nodes["you"]["weapon"].card_id == "Spear" and _equip_nodes["you"]["armor"].card_id == "EightDiagram" and _equip_nodes["you"]["offensiveHorse"].card_id == "ChiTu" and _equip_nodes["you"]["defensiveHorse"].name == "EmptySlot_defensiveHorse", "own equipment zone: 丈八蛇矛/八卦阵/赤兔 + own +1 horse empty slot")
	_expect((_judgment_nodes["you"] as Array).size() == 2 and _judgment_nodes["you"][0].card_id == "indulgence" and _judgment_nodes["you"][1].card_id == "supply_shortage", "own judgment zone intact: 乐不思蜀 + 兵粮寸断")

	# Info target inventory + payload mapping.
	var counts := {"general": 0, "equipment": 0, "slot": 0, "judgment": 0, "hand": 0}
	var payload_ok := true
	for target in _info_targets:
		var cat := String(target["category"])
		counts[cat] = int(counts.get(cat, 0)) + 1
		if _info_payload(target).is_empty():
			payload_ok = false
	_expect(counts["general"] == 4 and counts["equipment"] == 7 and counts["slot"] == 1 and counts["judgment"] == 6 and counts["hand"] == 12 and _info_targets.size() == 30, "info targets: 4 generals, 7 equipped cards, 1 own empty slot, 6 judgments, 12 hand backs = 30")
	_expect(payload_ok, "every info target maps to a non-empty tooltip payload")

	var g_you := _info_payload(_find_info_target("general:you"))
	_expect(String(g_you["title"]) == "赵云" and String(g_you["subtitle"]).contains("蜀") and String(g_you["subtitle"]).contains("4 / 4") and _tooltip_headings(g_you) == "龙胆", "general tooltip: own 赵云 · 蜀 · 4/4 · 龙胆")
	var g_cc := _info_payload(_find_info_target("general:caocao"))
	_expect(String(g_cc["title"]) == "曹操" and String(g_cc["kind"]).contains("主公") and _tooltip_headings(g_cc) == "奸雄|护驾（主公技）", "general tooltip: Cao Cao · 主公 · 奸雄 + 护驾（主公技）")
	var e_own := _info_payload(_find_info_target("equipment:you:weapon"))
	_expect(String(e_own["title"]) == "丈八蛇矛" and String(e_own["subtitle"]).contains("你的装备区") and _tooltip_section_text(e_own).contains("两张手牌当【杀】") and _tooltip_headings(e_own) == "牌面效果|主动使用（mock）" and _tooltip_section_text(e_own, 1).contains("选择 2 张手牌"), "own weapon tooltip: 丈八蛇矛 + active-use hint section")
	var s_own := _info_payload(_find_info_target("slot:you:defensiveHorse"))
	_expect(String(s_own["badge"]) == "空槽" and String(s_own["title"]).contains("+1 马"), "own empty slot tooltip still works: +1 马槽")
	var e_cc := _info_payload(_find_info_target("equipment:caocao:weapon"))
	_expect(String(e_cc["title"]) == "麒麟弓" and String(e_cc["subtitle"]).contains("对手装备区") and String(e_cc["subtitle"]).contains("曹操") and _tooltip_section_text(e_cc).contains("坐骑牌"), "overlaid opponent equipment tooltip: 曹操 麒麟弓")
	var e_cc_armor := _info_payload(_find_info_target("equipment:caocao:armor"))
	_expect(String(e_cc_armor["title"]) == "仁王盾" and _tooltip_section_text(e_cc_armor).contains("黑色【杀】对你无效"), "overlaid opponent equipment tooltip: 曹操 仁王盾")
	var e_zg := _info_payload(_find_info_target("equipment:zhugeliang:weapon"))
	_expect(String(e_zg["title"]) == "雌雄双股剑" and String(e_zg["subtitle"]).contains("诸葛亮") and _tooltip_section_text(e_zg).contains("弃置一张手牌"), "overlaid opponent equipment tooltip: 诸葛亮 雌雄双股剑")
	var e_zy := _info_payload(_find_info_target("equipment:zhouyu:weapon"))
	_expect(String(e_zy["title"]) == "贯石斧" and String(e_zy["subtitle"]).contains("周瑜") and _tooltip_section_text(e_zy).contains("弃置两张牌"), "overlaid opponent equipment tooltip: 周瑜 贯石斧")
	var j_ind := _info_payload(_find_info_target("judgment:you:indulgence"))
	_expect(String(j_ind["title"]) == "乐不思蜀" and _tooltip_section_text(j_ind).contains("红桃"), "own judgment tooltip: 乐不思蜀")
	var j_sup := _info_payload(_find_info_target("judgment:you:supply_shortage"))
	_expect(String(j_sup["title"]) == "兵粮寸断" and String(j_sup["badge"]) == "程序占位牌面" and _tooltip_section_text(j_sup).contains("梅花"), "own judgment tooltip: 兵粮寸断 placeholder")
	var j_light := _info_payload(_find_info_target("judgment:caocao:lightning"))
	_expect(String(j_light["title"]) == "闪电" and String(j_light["subtitle"]).contains("对手判定区") and String(j_light["subtitle"]).contains("曹操") and _tooltip_section_text(j_light).contains("雷电伤害"), "overlaid top judgment tooltip: 曹操 闪电")
	var j_cc_ind := _info_payload(_find_info_target("judgment:caocao:indulgence"))
	_expect(String(j_cc_ind["title"]) == "乐不思蜀" and String(j_cc_ind["subtitle"]).contains("曹操"), "overlaid top judgment tooltip: 曹操 乐不思蜀")
	var j_zg := _info_payload(_find_info_target("judgment:zhugeliang:indulgence"))
	_expect(String(j_zg["title"]) == "乐不思蜀" and String(j_zg["subtitle"]).contains("诸葛亮"), "overlaid top judgment tooltip: 诸葛亮 乐不思蜀")
	var j_zy := _info_payload(_find_info_target("judgment:zhouyu:supply_shortage"))
	_expect(String(j_zy["title"]) == "兵粮寸断" and String(j_zy["subtitle"]).contains("周瑜") and String(j_zy["badge"]) == "程序占位牌面", "overlaid top judgment tooltip: 周瑜 兵粮寸断 placeholder")
	for hand_key in [["zhugeliang", 4], ["caocao", 3], ["zhouyu", 5]]:
		var hp := _info_payload(_find_info_target("hand:%s:0" % String(hand_key[0])))
		_expect(String(hp["title"]) == "手牌 %d 张" % int(hand_key[1]) and String(hp["subtitle"]).contains(String(MockData.GENERAL_INFO[String(hand_key[0])]["name"])), "hand fan tooltip: %s shows 手牌 %d 张" % [String(hand_key[0]), int(hand_key[1])])

	# Picking: overlays win over the standee body box; center picks still work.
	for pick_key in ["equipment:caocao:weapon", "equipment:caocao:armor", "equipment:zhugeliang:weapon", "equipment:zhouyu:weapon", "judgment:caocao:lightning", "judgment:caocao:indulgence", "judgment:zhugeliang:indulgence", "judgment:zhouyu:supply_shortage", "hand:caocao:0", "hand:caocao:2", "hand:zhouyu:0", "hand:zhouyu:4", "hand:zhugeliang:0"]:
		var tkey := String(pick_key)
		var picked_t: Dictionary = _pick_target_for_test(tkey)
		_expect(String(picked_t.get("key", "")) == tkey, "info ray pick hits front overlay: %s (got %s)" % [tkey, String(picked_t.get("key", ""))])
	# Equipment fan overlaps: right card center should still pick itself, not its sibling/general.
	for pick_key in ["general:caocao", "general:zhugeliang", "general:zhouyu", "equipment:you:weapon", "judgment:you:supply_shortage"]:
		var tkey2 := String(pick_key)
		var picked_t2: Dictionary = _pick_target_for_test(tkey2)
		_expect(String(picked_t2.get("key", "")) == tkey2, "info ray pick hits: %s (got %s)" % [tkey2, String(picked_t2.get("key", ""))])

	# HUD tooltip still works + hides; compact size, clamped inside the left table area.
	_set_hovered_info(_find_info_target("general:caocao"))
	var snap: Dictionary = _hud.tooltip_snapshot()
	_expect(bool(snap["visible"]) and String(snap["title"]) == "曹操" and String(snap["body"]).contains("造成此伤害的牌") and String(snap["body"]).contains("魏势力角色"), "HUD tooltip renders Cao Cao title + both skills")
	_hud.place_tooltip(Vector2(900.0, 250.0))
	snap = _hud.tooltip_snapshot()
	var tip_size: Vector2 = snap["size"]
	var tip_pos: Vector2 = snap["position"]
	_expect(tip_size.x >= 380.0 and tip_size.x < 420.0 and tip_size.y > 150.0 and tip_pos.x >= 0.0 and tip_pos.y >= 0.0 and tip_pos.x + tip_size.x <= 1228.0 and tip_pos.y + tip_size.y <= 900.0, "HUD tooltip measured %dx%d and stays inside the 1228px table area at %s" % [int(tip_size.x), int(tip_size.y), str(tip_pos)])
	_hud.place_tooltip(Vector2(1200.0, 860.0))
	snap = _hud.tooltip_snapshot()
	tip_pos = snap["position"]
	tip_size = snap["size"]
	_expect(tip_pos.x + tip_size.x <= 1228.0 and tip_pos.y + tip_size.y <= 900.0 and tip_pos.x < 1200.0 and tip_pos.y < 860.0, "HUD tooltip flips above-left inside table area near bottom-right (%s)" % str(tip_pos))
	_expect(_hud._hint_label.text.contains("正在查看【曹操】"), "bottom hint switches to viewing state while tooltip shown")
	_set_hovered_info(_find_info_target("hand:zhouyu:0"))
	_expect(_hud.tooltip_snapshot()["title"] == "手牌 5 张", "hovering Zhou Yu fan back shows 手牌 5 张 tooltip")
	var w_card = _hand_fan_nodes["zhouyu"][0]
	await get_tree().create_timer(0.28).timeout
	_expect(w_card._glow > 0.30, "hovered hand-back fan card gets a rim glow (glow=%.2f)" % w_card._glow)
	_set_hovered_info({})
	_expect(not bool(_hud.tooltip_snapshot()["visible"]) and _hovered_info.is_empty(), "leaving target hides tooltip")
	await get_tree().create_timer(0.25).timeout
	_expect(w_card._glow < 0.15, "hand-back glow fades after leaving (glow=%.2f)" % w_card._glow)

	# ── R3 extra: right-side log panel ─────────────────────────────────────
	var initial_count: int = _hud.log_line_count()
	_expect(_hud._log_panel != null and _hud._log_panel.name == "LogPanel" and _hud._log_panel.visible, "right log panel exists and is visible")
	_expect(_hud._hud_root.size.x <= 1228.01 and _hud._log_panel.position.x >= _hud._hud_root.size.x + 10.0 and _hud._log_panel.position.x + _hud._log_panel.size.x <= 1600.0, "log panel (x=%d,w=%d) sits right of the %dpx table HUD without overlap" % [int(_hud._log_panel.position.x), int(_hud._log_panel.size.x), int(_hud._hud_root.size.x)])
	_expect(_hud._log_panel.size.x >= 340.0 and _hud._log_panel.size.x <= 380.0 and _hud._log_panel.size.y >= 800.0, "log panel fixed width %dpx in requested 340-380 range, height %dpx" % [int(_hud._log_panel.size.x), int(_hud._log_panel.size.y)])
	_expect(initial_count == 24 and initial_count >= 15 and initial_count <= 25, "initial mock log has %d entries (15-25 expected)" % initial_count)
	var log_text: String = _hud.log_plain_text()
	_expect(_hud._log_label.bbcode_enabled and _hud._log_label.text.contains("[color=#d6ad62]") and _hud._log_label.text.contains("[color=#9cc8ff]") and _hud._log_label.text.contains("[color=#e0ca82]") and _hud._log_label.text.contains("[color=#ff9b8a]"), "log uses RichTextLabel BBCode multi-colour styles (turn/skill/judge/damage)")
	for needle in ["你的回合", "判定阶段", "摸牌阶段", "出牌阶段", "使用了", "发动【", "弃置了", "判定 ·"]:
		_expect(log_text.contains(String(needle)), "initial log includes '%s'" % String(needle))
	await get_tree().process_frame
	await get_tree().process_frame
	var bar: VScrollBar = _hud.log_scroll_bar()
	_expect(bar != null and _hud._log_label.scroll_active and _hud._log_label.scroll_following, "log text control is scrollable with auto-follow")
	var scroll_ok: bool = bar != null and bar.max_value > bar.page and bar.page > 0.0
	_expect(scroll_ok, "initial log overflows and exposes a real vertical scroll range (max=%.1f page=%.1f value=%.1f)" % [bar.max_value if bar != null else -1.0, bar.page if bar != null else -1.0, bar.value if bar != null else -1.0])
	await get_tree().process_frame
	_expect(bar != null and bar.value >= bar.max_value - bar.page - 3.0, "log scroll is parked at the newest (bottom) entry")
	_expect(_hud._log_panel.mouse_filter == Control.MOUSE_FILTER_STOP and _hud._log_label.mouse_filter == Control.MOUSE_FILTER_STOP, "log panel accepts mouse wheel while tooltip remains click-through")
	# ── R4 supplement: player skill button / mock activation ────────────────
	var longdan_model: Dictionary = MockData.tooltip_for_skill("longdan")
	_expect(String(longdan_model.get("title", "")) == "龙胆" and String(longdan_model.get("kind", "")).contains("武将技能") and String(longdan_model.get("subtitle", "")).contains("赵云") and _tooltip_section_text(longdan_model).contains("【杀】当【闪】") and _tooltip_section_text(longdan_model).contains("【闪】当【杀】"), "skill tooltip model from data: 龙胆 · 赵云 · 杀当闪/闪当杀")
	var skill_btn: Button = _hud.skill_button("longdan")
	_expect(skill_btn != null and skill_btn.visible and _hud._skill_buttons.size() == 1, "one visible player skill button exists for Zhao Yun")
	var skill_rect: Rect2 = skill_btn.get_global_rect()
	_expect(skill_btn.text == "龙胆   Q" and String(skill_btn.get_meta("skill_state")) == "idle", "idle skill button text is '龙胆   Q' with state idle")
	var hand_left_edge := INF
	for c in _cards:
		hand_left_edge = minf(hand_left_edge, _card_screen_bbox(c).position.x)
	_expect(skill_rect.position.x >= 20.0 and skill_rect.end.x <= 232.1 and skill_rect.position.y >= 440.0 and skill_rect.end.y <= 502.0 and skill_rect.end.x <= hand_left_edge - 10.0 and skill_rect.end.x < _hud._log_panel.position.x, "skill button sits LEFT of the hand fan (button right=%.0f, hand left=%.1f), above own standee and clear of log panel" % [skill_rect.end.x, hand_left_edge])
	# Tooltip reuse + signal handlers.
	_forced_skill_tooltip_id = "longdan"
	_on_skill_hover_started("longdan")
	snap = _hud.tooltip_snapshot()
	_expect(_skill_hover_id == "longdan" and bool(snap["visible"]) and String(snap["title"]) == "龙胆" and String(snap["body"]).contains("【杀】当【闪】") and _hud._hint_label.text.contains("正在查看【龙胆】"), "hovering skill button shows shared info card + viewing hint")
	_on_skill_hover_ended("longdan")
	_expect(_skill_hover_id == "" and not bool(_hud.tooltip_snapshot()["visible"]), "leaving skill button hides its tooltip")
	_forced_skill_tooltip_id = ""
	# Button pressed signal -> armed (waiting for a hand card).
	skill_btn.pressed.emit()
	_expect(_skill_state == "armed" and _armed_skill_id == "longdan" and String(skill_btn.get_meta("skill_state")) == "armed" and skill_btn.text.contains("选牌"), "skill button pressed enters armed state ('龙胆 · 选牌')")
	var all_hints := true
	for c in _cards:
		if not c.skill_hint or c.selected:
			all_hints = false
	_expect(all_hints and _own_seat.hover_focus, "armed state highlights every hand card (skill_hint) and own general (hover_focus)")
	_expect(_hud._status_label.text.contains("龙胆 · 待选牌") and _hud._hint_label.text.contains("请选择一张手牌") and _hud._hint_label.text.contains("右键 / Esc 取消"), "armed HUD status + hint ask to choose a hand card")
	await get_tree().create_timer(0.30).timeout
	_expect(_cards[0]._glow > 0.22, "armed hand cards visibly glow (leftmost glow=%.2f)" % _cards[0]._glow)
	var armed_count: int = _hud.log_line_count()
	# Right click cancels armed without playing or logging.
	_handle_right_click(_cards[2])
	_expect(_skill_state == "idle" and _play_phase == "idle" and _cards.size() == 6 and _hud.log_line_count() == armed_count and skill_btn.text == "龙胆   Q", "right click cancels armed skill without confirming/logging")
	var any_hint := false
	for c in _cards:
		if c.skill_hint:
			any_hint = true
	_expect(not any_hint and not _own_seat.hover_focus, "cancelling armed skill clears all hand/general highlights")
	# Q shortcut path (same _toggle_skill handler as KEY_Q) -> armed -> left-click hand card completes mock activation.
	_toggle_skill("longdan")
	_expect(_skill_state == "armed", "Q/toggle enters armed state again")
	_handle_left_click(_cards[0])
	_expect(_skill_state == "used" and _used_skill_id == "longdan" and _armed_skill_id == "" and String(skill_btn.get_meta("skill_state")) == "used" and skill_btn.text == "龙胆 · 已发动", "left-clicking a hand card completes mock 龙胆 and button becomes '龙胆 · 已发动'")
	_expect(_cards[0].skill_hint and not _cards[1].skill_hint and not _cards[0].selected and _own_seat.hover_focus, "used state keeps chosen hand card + own general highlighted, without selecting card")
	var used_count: int = _hud.log_line_count()
	_expect(used_count == initial_count + 1 and _hud.log_plain_text().strip_edges().ends_with("你 发动了【龙胆】，将【杀】当【闪】使用（mock）"), "skill activation appends blue skill log line (lines %d -> %d)" % [initial_count, used_count])
	_expect(_hud._status_label.text.contains("龙胆 · 已发动") and _hud._hint_label.text.contains("【龙胆】已发动（mock）"), "HUD status/hint reflect used skill state")
	await get_tree().process_frame
	await get_tree().process_frame
	var bar3: VScrollBar = _hud.log_scroll_bar()
	_expect(bar3 != null and bar3.value >= bar3.max_value - bar3.page - 3.0, "skill log append keeps scroll at bottom")
	# Reset restores initial skill state + log.
	reset_table()
	_expect(_skill_state == "idle" and _armed_skill_id == "" and _used_skill_id == "" and not _own_seat.hover_focus and skill_btn.text == "龙胆   Q" and String(skill_btn.get_meta("skill_state")) == "idle", "reset_table restores idle skill button/general highlights")
	var hints_after_reset := false
	for c in _cards:
		if c.skill_hint or c.selected:
			hints_after_reset = true
	_expect(not hints_after_reset and _hud.log_line_count() == initial_count and not _hud.log_plain_text().contains("你 发动了【龙胆】"), "reset clears hand hints and restores initial log (no skill line)")
	_expect(_hud._status_label.text.contains("手牌 6 张") and not _hud._status_label.text.contains("龙胆"), "reset status has no skill suffix and hand 6")

	# ── R4 supplement 2: active weapon 丈八蛇矛 mock flow ───────────────────
	var spear_node = _equip_nodes["you"]["weapon"]
	_expect(spear_node.card_id == "Spear" and spear_node._face_mat.albedo_texture == _textures["card:Spear"] and _textures.get("card:Spear") != null, "own weapon card is the real 丈八蛇矛 face (Spear.png synced)")
	var spear_target := _find_info_target("equipment:you:weapon")
	_expect(_is_own_active_weapon_target(spear_target) and not _is_own_active_weapon_target(_find_info_target("equipment:you:armor")) and not _is_own_active_weapon_target(_find_info_target("equipment:caocao:weapon")), "only own 丈八蛇矛 target is clickable active weapon (own armor / opponent weapons excluded)")
	_expect(String(_pick_target_for_test("equipment:you:weapon").get("key", "")) == "equipment:you:weapon", "tapped/tilted? own weapon still ray-pickable")
	_expect(_weapon_state == "idle" and _weapon_selected.is_empty(), "weapon state starts idle")
	var w_count0: int = _hud.log_line_count()
	_arm_weapon()
	_expect(_weapon_state == "armed" and _weapon_armed_id == "Spear" and _weapon_selected.is_empty() and is_equal_approx(spear_node.manual_glow_target, 0.84), "clicking own 丈八蛇矛 enters weapon-armed state and lights the weapon")
	_expect(_hud._status_label.text.contains("丈八蛇矛 · 选牌 0/2") and _hud._hint_label.text.contains("请选择 2 张手牌当【杀】使用") and _hud._hint_label.text.contains("还需选 2 张"), "armed weapon HUD asks to choose 2 hand cards (0/2, still need 2)")
	await get_tree().create_timer(0.28).timeout
	_expect(spear_node._glow > 0.55, "armed weapon card visibly glows (glow=%.2f)" % spear_node._glow)
	# Select exactly one card: selected style works, but right click must NOT trigger.
	_handle_left_click(_cards[0])
	_expect(_weapon_state == "armed" and _weapon_selected.size() == 1 and _cards[0].selected and not _cards[1].selected, "left click selects first hand card in weapon mode (selected style on)")
	_expect(_hud._status_label.text.contains("丈八蛇矛 · 选牌 1/2") and _hud._hint_label.text.contains("已选 1/2") and _hud._hint_label.text.contains("还需选 1 张"), "with 1 selected HUD says 1/2 and still needs 1")
	_handle_right_click(_cards[0])
	_expect(_weapon_state == "armed" and _play_phase == "idle" and _cards.size() == 6 and _weapon_selected.size() == 1 and _hud.log_line_count() == w_count0, "right-click with only 1 selected does NOT trigger weapon, play or log")
	# Toggle second on, toggle it off (重选), then pick a different second card.
	_handle_left_click(_cards[1])
	_expect(_weapon_selected.size() == 2 and _cards[1].selected and _hud._hint_label.text.contains("已选 2/2") and _hud._hint_label.text.contains("右键确认"), "second selected card brings selection to 2/2 and right-click confirm is offered")
	_handle_left_click(_cards[1])
	_expect(_weapon_selected.size() == 1 and not _cards[1].selected and _weapon_state == "armed", "clicking a selected card again removes it (reselectable)")
	_handle_left_click(_cards[2])
	_expect(_weapon_selected.size() == 2 and _weapon_selected.has(_cards[0]) and _weapon_selected.has(_cards[2]) and _cards[2].selected, "reselect different second card -> 2/2")
	# Esc/cancel path.
	_cancel_weapon_arm()
	_expect(_weapon_state == "idle" and _weapon_selected.is_empty() and not _cards[0].selected and not _cards[2].selected and is_equal_approx(spear_node.manual_glow_target, 0.0), "Esc/cancel exits weapon mode, clears highlights and turns weapon glow off")
	_expect(_hud.log_line_count() == w_count0 and _play_phase == "idle" and _cards.size() == 6 and not _hud._status_label.text.contains("丈八蛇矛"), "cancel leaves hand/log unchanged and clears weapon status")
	# Re-arm, pick 2, right-click confirm -> both fly, hand 6->4, log appended, weapon resets.
	_arm_weapon()
	_handle_left_click(_cards[0])
	_handle_left_click(_cards[2])
	var wc_a = _cards[0]
	var wc_b = _cards[2]
	_handle_right_click(wc_a)
	_expect(_play_phase == "flying" and _play_is_weapon and _playing_card == wc_a and _playing_card_b == wc_b, "right-click with 2 selected launches both cards into weapon flight")
	_expect(_weapon_state == "idle" and _weapon_armed_id == "" and _weapon_selected.is_empty() and is_equal_approx(spear_node.manual_glow_target, 0.0), "confirm resets weapon state, selection list and weapon glow immediately")
	_expect(_cards.size() == 4 and _hand_ids.size() == 4 and not _hand_ids.has("slash") and not _hand_ids.has("peach"), "two chosen hand cards leave the hand: 6 -> 4 cards")
	_expect(wc_a.get_parent() == self and wc_b.get_parent() == self and wc_a.free_mode and wc_b.free_mode and not wc_a.selected and not wc_b.selected and not _played_sample.visible, "both chosen cards detached into scripted flight; sample card hidden")
	_expect(absf(_cards[0].rest_position.x - (-1.2)) < 0.001, "remaining 4 cards reflow to centered 4-card fan (leftmost rest x=%.2f)" % _cards[0].rest_position.x)
	var w_count1: int = _hud.log_line_count()
	_expect(w_count1 == w_count0 + 1 and _hud.log_plain_text().strip_edges().ends_with("你 发动【丈八蛇矛】，将两张手牌当【杀】使用"), "weapon activation appends log line '你 发动【丈八蛇矛】，将两张手牌当【杀】使用' (%d -> %d)" % [w_count0, w_count1])
	_expect(_hud._status_label.text.contains("丈八蛇矛 · 当【杀】") and _hud._hint_label.text.contains("已发动【丈八蛇矛】"), "HUD status/hint show weapon mock activation")
	await get_tree().create_timer(0.78).timeout
	_expect(_play_phase == "shown" and _playing_card == wc_a and _playing_card_b == wc_b, "weapon flight reaches shown state with both cards alive")
	_expect(_playing_card.position.distance_to(WEAPON_TARGET_POS_A) < 0.07 and _playing_card_b.position.distance_to(WEAPON_TARGET_POS_B) < 0.07, "both cards hover at two side-by-side play-area targets")
	_expect(absf(_playing_card.position.x - _playing_card_b.position.x) > 1.0 and _playing_card._glow > 0.40 and _playing_card_b._glow > 0.40, "two displayed cards are spatially separated and glowing")
	_expect(absf(_cards[0].position.x - (-1.2)) < 0.06, "remaining hand cards animate into new 4-card fan positions (x=%.3f)" % _cards[0].position.x)
	await get_tree().create_timer(0.10).timeout
	await get_tree().process_frame
	var bar4: VScrollBar = _hud.log_scroll_bar()
	_expect(bar4 != null and bar4.value >= bar4.max_value - bar4.page - 3.0, "weapon log append keeps scroll at bottom")
	await get_tree().create_timer(2.35).timeout
	_expect(_play_phase == "idle" and _playing_card == null and _playing_card_b == null and _cards.size() == 6 and _hand_ids.size() == 6 and _played_sample.visible, "weapon mock auto-resets after ~3s restoring full hand")
	_expect(_weapon_state == "idle" and _hud.log_line_count() == w_count1, "auto-reset keeps weapon idle and keeps the appended weapon log line")
	reset_table()
	_expect(_weapon_state == "idle" and _hud.log_line_count() == initial_count and not _hud.log_plain_text().contains("你 发动【丈八蛇矛】") and _hud._status_label.text.contains("手牌 6 张"), "reset_table restores initial log (no weapon line) and idle weapon state")

	# Camera / layout: 3D content right edge stays left of log panel.
	var max_right := 0.0
	for pid2 in ["you", "zhugeliang", "caocao", "zhouyu"]:
		for t in _info_targets:
			if String(t["player"]) == pid2:
				max_right = maxf(max_right, _project_view_point(t["node"].global_transform * Vector3.ZERO).x)
	_expect(max_right < _hud._log_panel.position.x - 4.0, "all registered 3D objects project left of the log panel (max x=%.1f < %d)" % [max_right, int(_hud._log_panel.position.x)])

	# ── Hand feel + flip still intact ──────────────────────────────────────
	var c2 = _cards[2]
	var rest_y: float = c2.position.y
	_set_hovered(c2)
	_expect(c2.hovered and not c2.selected, "hover flags target card only")
	await get_tree().create_timer(0.32).timeout
	_expect(c2.position.y > rest_y + 0.10, "hover lifts card (dy=%.3f)" % (c2.position.y - rest_y))
	_set_hovered(null)
	var c0 = _cards[0]
	var screen_pos := _cam.unproject_position(c0.global_position)
	var picked = _pick_card(screen_pos)
	_expect(picked == c0, "ray pick at card[0] centre resolves to card[0]")
	var c3 = _cards[3]
	_handle_left_click(c3)
	_expect(c3.selected and not c3.is_face_down(), "first left click selects card, face up")
	await get_tree().create_timer(0.30).timeout
	_expect(c3.position.y > rest_y + 0.20, "selected card rises higher than rest (dy=%.3f)" % (c3.position.y - rest_y))
	_expect(c3._glow > 0.68, "selected card glow ramps up (glow=%.2f)" % c3._glow)
	_handle_left_click(c3)
	_expect(c3.is_face_down() and c3.is_flipping(), "second left click starts flip animation")
	await get_tree().create_timer(0.60).timeout
	_expect(not c3.is_flipping() and c3.is_face_down() and absf(wrapf(c3._flipper.rotation.y - PI, -PI, PI)) < 0.001, "flip animation completes face down")
	_handle_left_click(c3)
	await get_tree().create_timer(0.60).timeout
	_expect(not c3.is_flipping() and not c3.is_face_down() and absf(c3._flipper.rotation.y) < 0.001, "flip back completes face up, angle normalised")
	var c1 = _cards[1]
	_handle_left_click(c1)
	_expect(c1.selected and not c3.selected, "clicking another card moves selection")
	var c4 = _cards[4]
	_set_hovered(c4)
	_handle_flip_key()
	_expect(c4.is_face_down() and not c4.selected and c4.is_flipping(), "F flips hovered card without selecting it")
	await get_tree().create_timer(0.60).timeout
	_handle_flip_key()
	await get_tree().create_timer(0.60).timeout
	_expect(not c4.is_face_down(), "F flips it back face up")
	_set_hovered(null)

	# ── Right click rules + confirm play + log append ───────────────────────
	_handle_right_click(c4)
	_expect(_play_phase == "idle" and _cards.size() == 6 and not c4.selected and _hud.log_line_count() == initial_count, "right click unselected card does not confirm/select/append log")
	_handle_left_click(c1)
	_expect(c1.selected, "c1 re-selected for face-down guard")
	_handle_left_click(c1)
	await get_tree().create_timer(0.60).timeout
	_handle_right_click(c1)
	_expect(_play_phase == "idle" and _cards.size() == 6 and c1.is_face_down() and _hud.log_line_count() == initial_count, "right click selected face-down card does not confirm/append log")
	_handle_left_click(c1)
	await get_tree().create_timer(0.60).timeout
	_handle_left_click(c3)
	_expect(c3.selected and not c3.is_face_down(), "c3 selected face up before confirm")
	var rest_x_before: float = _cards[0].rest_position.x
	_handle_right_click(c3)
	_expect(_play_phase == "flying" and _playing_card == c3, "right click selected face-up card enters flying play state")
	_expect(_cards.size() == 5 and _hand_ids.size() == 5 and not _hand_ids.has("ex_nihilo"), "hand count drops 6 -> 5")
	_expect(c3.free_mode and c3.get_parent() == self and not c3.selected and not _played_sample.visible, "played card detached into scripted flight; sample hidden")
	_expect(_hud._status_label.text.contains("手牌 5 张") and _hud._status_label.text.contains("已出牌【无中生有】"), "HUD status syncs hand 5 + played card")
	_expect(is_equal_approx(rest_x_before, -2.0) and absf(_cards[0].rest_position.x - (-1.6)) < 0.001, "remaining hand rest poses reflow to 5-card fan")
	var after_confirm_count: int = _hud.log_line_count()
	_expect(after_confirm_count == initial_count + 1 and _hud.log_plain_text().strip_edges().ends_with("你 使用了【无中生有】"), "right-click confirm appends log line '你 使用了【无中生有】' (lines %d -> %d)" % [initial_count, after_confirm_count])
	await get_tree().create_timer(0.75).timeout
	_expect(_play_phase == "shown" and _playing_card == c3 and _playing_card.position.distance_to(PLAY_TARGET_POS) < 0.06, "confirm flight arrives above play zone")
	_expect(_playing_card._glow > 0.40 and absf(_cards[0].position.x - (-1.6)) < 0.06, "played card glow + remaining hand animated to new fan")
	await get_tree().create_timer(0.10).timeout
	await get_tree().process_frame
	var bar2: VScrollBar = _hud.log_scroll_bar()
	_expect(bar2 != null and bar2.value >= bar2.max_value - bar2.page - 3.0, "appended log line keeps scroll at bottom (value=%.1f max=%.1f page=%.1f)" % [bar2.value if bar2 != null else -1.0, bar2.max_value if bar2 != null else -1.0, bar2.page if bar2 != null else -1.0])
	await get_tree().create_timer(2.50).timeout
	_expect(_play_phase == "idle" and _playing_card == null and _cards.size() == 6 and _hand_ids.size() == 6 and _hand_ids[3] == "ex_nihilo", "confirm-play auto-resets after ~3s with full 6-card hand")
	_expect(_played_sample.visible and _hud._status_label.text.contains("手牌 6 张") and not _hud._status_label.text.contains("已出牌"), "auto-reset restores sample card + HUD")
	_expect(_hud.log_line_count() == after_confirm_count, "auto-reset keeps the appended log line until explicit reset")
	# Click reset path during second confirm play.
	_handle_left_click(_cards[3])
	_handle_right_click(_cards[3])
	_expect(_play_phase == "flying" and _cards.size() == 5 and _hud.log_line_count() == after_confirm_count + 1, "second confirm-play starts and appends another log line")
	await get_tree().create_timer(0.15).timeout
	_finish_play_demo()
	_expect(_play_phase == "idle" and _cards.size() == 6 and _played_sample.visible and _hud.log_line_count() == after_confirm_count + 1, "click-reset restores hand immediately and keeps log history")
	# Explicit reset restores initial log.
	reset_table()
	_expect(_hud.log_line_count() == initial_count and _hud.log_plain_text().strip_edges().ends_with("—— 电脑1 的回合结束 ——") and _hud._log_label.text.contains("[color=#d6ad62]"), "reset_table restores the initial 24-line coloured log")
	await get_tree().process_frame
	await get_tree().process_frame
	var bars: VScrollBar = _hud.log_scroll_bar()
	_expect(bars != null and bars.value >= bars.max_value - bars.page - 3.0, "reset log is scrolled to bottom again")
	_expect(_hud._hint_label.text == Hud.IDLE_HINT and not bool(_hud.tooltip_snapshot()["visible"]), "reset restores idle hint and hides tooltip")

	_set_hovered(null)
	_clear_selection()
	_expect(not _has_selection(), "empty click / Esc clears selection")
	# Layout cycling + buttons.
	cycle_layout()
	_expect(_layout_index == 1 and _cards.size() == 4 and _hand_ids.size() == 4 and _hud.log_line_count() == initial_count, "layout 2 shows 4-card fan (log untouched)")
	_expect(_hud._status_label.text.contains("布局 2 / 3"), "HUD status follows layout")
	cycle_layout()
	_expect(_layout_index == 2 and _cards.size() == 3 and _hand_ids.size() == 3, "layout 3 shows 3-card fan")
	cycle_layout()
	_expect(_layout_index == 0 and _cards.size() == 6 and _hand_ids.size() == 6, "layout wraps back to 6-card fan")
	_select_card(_cards[0])
	_cards[0].toggle_flip()
	await get_tree().create_timer(0.60).timeout
	_expect(_cards[0].is_face_down(), "pre-reset card is flipped")
	reset_table()
	_expect(_layout_index == 0 and _cards.size() == 6 and _hud.log_line_count() == initial_count, "reset restores default layout and initial log")
	var any_dirty := false
	for c in _cards:
		if c.selected or c.hovered or c.is_face_down():
			any_dirty = true
	_expect(not any_dirty, "reset clears selection, hover and flipped faces")
	_hud._layout_btn.pressed.emit()
	_expect(_layout_index == 1 and _cards.size() == 4, "HUD layout button cycles to 4-card fan")
	_hud._reset_btn.pressed.emit()
	_expect(_layout_index == 0 and _cards.size() == 6, "HUD reset button returns to default 6-card fan")

	print("SELFTEST RESULT: %d checks, %d failed" % [_test_checks, _test_failures.size()])
	for failure in _test_failures:
		print("  FAILED: %s" % failure)
	get_tree().quit(0 if _test_failures.is_empty() else 1)


func _layouts_ok() -> bool:
	if LAYOUTS.size() != 3:
		return false
	return int(LAYOUTS[0]["count"]) == 6 and int(LAYOUTS[1]["count"]) == 4 and int(LAYOUTS[2]["count"]) == 3
