extends CanvasLayer
## Screen-space HUD. Lives on a CanvasLayer so every glyph stays crisp and unaffected by the 3D camera.

signal layout_pressed
signal reset_pressed
## R4: player skill button events (left click / hover for tooltip).
signal skill_pressed(skill_id)
signal skill_hover_started(skill_id)
signal skill_hover_ended(skill_id)

const INK := Color(0.96, 0.90, 0.80)
const GOLD_BRIGHT := Color(1.0, 0.86, 0.56)
const GOLD_DIM := Color(0.78, 0.66, 0.44)
const IDLE_HINT := "悬停看详情  ·  左键选牌  ·  右键确认出牌  ·  再点选中牌翻面"

const TOOLTIP_WIDTH := 392.0
const TOOLTIP_MARGIN := 16.0
const TOOLTIP_GAP := 26.0
## Keep hover cards above the hand fan / bottom hint so they never cover card controls.
const TOOLTIP_SAFE_BOTTOM := 500.0

## R3: fixed-width table area on the left + 348px log panel on the right (1600x900 logical design).
const TABLE_AREA_WIDTH := 1228.0
const DESIGN_HEIGHT := 900.0
const LOG_PANEL_X := 1240.0
const LOG_PANEL_Y := 12.0
const LOG_PANEL_WIDTH := 348.0
const LOG_PANEL_HEIGHT := 876.0
const LOG_COLOR_TURN := "#d6ad62"
const LOG_COLOR_SYSTEM := "#c7a96d"
const LOG_COLOR_PHASE := "#a99c88"
const LOG_COLOR_JUDGE := "#e0ca82"
const LOG_COLOR_SKILL := "#9cc8ff"
const LOG_COLOR_DAMAGE := "#ff9b8a"
const LOG_COLOR_HEAL := "#9fe0a0"
const LOG_COLOR_ACTION := "#e6dac6"
const LOG_COLOR_OPPONENT_ACTION := "#f0c99b"
const LOG_COLOR_DEFAULT := "#c9baa4"

## R4 final: skill button sits to the LEFT of the hand fan (right edge 28+204=232 < hand left edge ~260),
## directly above own bottom-left standee and clear of the right-side log panel; 1280x720 scales proportionally.
const SKILL_BAR_POS := Vector2(28.0, 448.0)
const SKILL_BUTTON_WIDTH := 204.0
const SKILL_BUTTON_HEIGHT := 52.0

var _status_label: Label
var _hint_label: Label
var _layout_btn: Button
var _reset_btn: Button

# Hover information card (follows the pointer, never takes mouse input).
var _hud_root: Control
var _ui_font: Font
var _bold_font: Font
var _tooltip_panel: PanelContainer
var _tooltip_content: VBoxContainer
var _tooltip_title_label: Label
var _tooltip_kind_label: Label
var _tooltip_subtitle_label: Label
var _tooltip_badge_label: Label
var _tooltip_body_labels: Array[String] = []
var _last_tooltip: Dictionary = {}
var _tooltip_visible := false

# R3 right-side log panel (RichTextLabel with BBCode colours + vertical scroll).
var _log_panel: PanelContainer
var _log_label: RichTextLabel
var _log_entries: Array = []
var _initial_log: Array = []
var _skill_box: HBoxContainer
var _skill_buttons: Dictionary = {}


func setup(ui_font: Font, bold_font: Font, title_font: Font) -> void:
	layer = 5
	var root := Control.new()
	root.name = "HudRoot"
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	# R3: HUD covers only the left table area; the right 348px belongs to the log panel.
	root.set_anchors_preset(Control.PRESET_TOP_LEFT)
	root.position = Vector2.ZERO
	root.size = Vector2(TABLE_AREA_WIDTH, DESIGN_HEIGHT)
	_hud_root = root
	_ui_font = ui_font
	_bold_font = bold_font
	_add_fade(root, true)
	_add_fade(root, false)

	# ---------------- title block (top-left) ----------------
	var header := VBoxContainer.new()
	header.name = "Header"
	header.position = Vector2(54.0, 24.0)
	header.add_theme_constant_override("separation", 0)
	header.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(header)

	var title_row := HBoxContainer.new()
	title_row.add_theme_constant_override("separation", 22)
	title_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	header.add_child(title_row)

	var title := Label.new()
	title.text = "三国杀"
	title.add_theme_font_override("font", title_font)
	title.add_theme_font_size_override("font_size", 88)
	title.add_theme_color_override("font_color", Color(0.985, 0.855, 0.585))
	title.add_theme_color_override("font_outline_color", Color(0.17, 0.09, 0.03, 0.92))
	title.add_theme_constant_override("outline_size", 4)
	title.add_theme_color_override("font_shadow_color", Color(0.0, 0.0, 0.0, 0.62))
	title.add_theme_constant_override("shadow_offset_x", 0)
	title.add_theme_constant_override("shadow_offset_y", 5)
	title.add_theme_constant_override("shadow_outline_size", 3)
	title.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title_row.add_child(title)

	var subtitle_box := VBoxContainer.new()
	subtitle_box.add_theme_constant_override("separation", 2)
	subtitle_box.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	subtitle_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title_row.add_child(subtitle_box)

	var subtitle_main := Label.new()
	subtitle_main.text = "2.5D 牌桌原型"
	subtitle_main.add_theme_font_override("font", bold_font)
	subtitle_main.add_theme_font_size_override("font_size", 32)
	subtitle_main.add_theme_color_override("font_color", Color(0.97, 0.93, 0.85))
	subtitle_main.add_theme_color_override("font_shadow_color", Color(0.0, 0.0, 0.0, 0.55))
	subtitle_main.add_theme_constant_override("shadow_offset_y", 2)
	subtitle_main.mouse_filter = Control.MOUSE_FILTER_IGNORE
	subtitle_box.add_child(subtitle_main)

	var subtitle_sub := Label.new()
	subtitle_sub.text = "GODOT 4.8  ·  实机渲染  ·  可交互"
	subtitle_sub.add_theme_font_override("font", ui_font)
	subtitle_sub.add_theme_font_size_override("font_size", 17)
	subtitle_sub.add_theme_color_override("font_color", Color(0.83, 0.71, 0.50, 0.92))
	subtitle_sub.mouse_filter = Control.MOUSE_FILTER_IGNORE
	subtitle_box.add_child(subtitle_sub)

	_status_label = Label.new()
	_status_label.name = "StatusLabel"
	_status_label.add_theme_font_override("font", ui_font)
	_status_label.add_theme_font_size_override("font_size", 21)
	_status_label.add_theme_color_override("font_color", Color(0.88, 0.80, 0.66, 0.95))
	_status_label.add_theme_color_override("font_shadow_color", Color(0.0, 0.0, 0.0, 0.55))
	_status_label.add_theme_constant_override("shadow_offset_y", 1)
	_status_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	header.add_child(_status_label)

	# ---------------- buttons (top-right) ----------------
	var btn_row := HBoxContainer.new()
	btn_row.name = "Buttons"
	btn_row.anchor_left = 1.0
	btn_row.anchor_right = 1.0
	btn_row.anchor_top = 0.0
	btn_row.anchor_bottom = 0.0
	btn_row.offset_left = -440.0
	btn_row.offset_right = -54.0
	btn_row.offset_top = 42.0
	btn_row.offset_bottom = 98.0
	btn_row.alignment = BoxContainer.ALIGNMENT_END
	btn_row.add_theme_constant_override("separation", 14)
	btn_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(btn_row)

	_layout_btn = _make_button("换个布局", true, bold_font, Vector2(184.0, 54.0))
	_layout_btn.name = "LayoutButton"
	_layout_btn.pressed.connect(func() -> void: layout_pressed.emit())
	btn_row.add_child(_layout_btn)

	_reset_btn = _make_button("重置牌桌", false, bold_font, Vector2(150.0, 54.0))
	_reset_btn.name = "ResetButton"
	_reset_btn.pressed.connect(func() -> void: reset_pressed.emit())
	btn_row.add_child(_reset_btn)

	var hotkeys := Label.new()
	hotkeys.text = "F 翻面  ·  L 换布局  ·  R 重置  ·  Esc 取消"
	hotkeys.anchor_left = 1.0
	hotkeys.anchor_right = 1.0
	hotkeys.anchor_top = 0.0
	hotkeys.anchor_bottom = 0.0
	hotkeys.offset_left = -560.0
	hotkeys.offset_right = -56.0
	hotkeys.offset_top = 108.0
	hotkeys.offset_bottom = 134.0
	hotkeys.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	hotkeys.add_theme_font_override("font", ui_font)
	hotkeys.add_theme_font_size_override("font_size", 16)
	hotkeys.add_theme_color_override("font_color", Color(0.84, 0.76, 0.62, 0.72))
	hotkeys.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(hotkeys)

	# ---------------- hint pill (bottom-centre) ----------------
	var bottom_center := CenterContainer.new()
	bottom_center.name = "HintCenter"
	bottom_center.anchor_left = 0.0
	bottom_center.anchor_right = 1.0
	bottom_center.anchor_top = 1.0
	bottom_center.anchor_bottom = 1.0
	bottom_center.offset_left = 0.0
	bottom_center.offset_right = 0.0
	bottom_center.offset_top = -96.0
	bottom_center.offset_bottom = -26.0
	bottom_center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(bottom_center)

	var pill := PanelContainer.new()
	pill.name = "HintPill"
	pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var pill_style := StyleBoxFlat.new()
	pill_style.bg_color = Color(0.035, 0.045, 0.06, 0.80)
	pill_style.border_color = Color(0.82, 0.67, 0.40, 0.42)
	pill_style.set_border_width_all(1)
	pill_style.set_corner_radius_all(26)
	pill_style.content_margin_left = 36.0
	pill_style.content_margin_right = 36.0
	pill_style.content_margin_top = 12.0
	pill_style.content_margin_bottom = 12.0
	pill_style.shadow_color = Color(0.0, 0.0, 0.0, 0.35)
	pill_style.shadow_size = 10
	pill_style.shadow_offset = Vector2(0.0, 4.0)
	pill.add_theme_stylebox_override("panel", pill_style)
	bottom_center.add_child(pill)

	_hint_label = Label.new()
	_hint_label.name = "HintLabel"
	_hint_label.text = IDLE_HINT
	_hint_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hint_label.add_theme_font_override("font", ui_font)
	_hint_label.add_theme_font_size_override("font_size", 24)
	_hint_label.add_theme_color_override("font_color", INK)
	_hint_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	pill.add_child(_hint_label)

	_build_tooltip(root, ui_font, bold_font)
	_build_log_panel(ui_font, bold_font)


## R4: build the visible skill buttons for the player's own general (data from mock_data.gd).
func set_skills(skills: Array) -> void:
	if _skill_box == null:
		_skill_box = HBoxContainer.new()
		_skill_box.name = "SkillBar"
		_skill_box.position = SKILL_BAR_POS
		_skill_box.add_theme_constant_override("separation", 10)
		_skill_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_hud_root.add_child(_skill_box)
	for entry in skills:
		var data: Dictionary = entry
		var skill_id := String(data.get("id", ""))
		if skill_id == "" or _skill_buttons.has(skill_id):
			continue
		var btn := Button.new()
		btn.name = "SkillButton_" + skill_id
		btn.custom_minimum_size = Vector2(SKILL_BUTTON_WIDTH, SKILL_BUTTON_HEIGHT)
		btn.focus_mode = Control.FOCUS_NONE
		btn.mouse_filter = Control.MOUSE_FILTER_STOP
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		btn.add_theme_font_override("font", _bold_font)
		btn.add_theme_font_size_override("font_size", 24)
		btn.set_meta("skill_id", skill_id)
		btn.set_meta("skill_name", String(data.get("name", skill_id)))
		btn.set_meta("skill_state", "idle")
		btn.pressed.connect(func() -> void: skill_pressed.emit(skill_id))
		btn.mouse_entered.connect(func() -> void: skill_hover_started.emit(skill_id))
		btn.mouse_exited.connect(func() -> void: skill_hover_ended.emit(skill_id))
		_skill_buttons[skill_id] = btn
		_skill_box.add_child(btn)
		_apply_skill_button(skill_id, "idle")


func _apply_skill_button(skill_id: String, state: String) -> void:
	if not _skill_buttons.has(skill_id):
		return
	var btn: Button = _skill_buttons[skill_id]
	var skill_name := String(btn.get_meta("skill_name"))
	btn.set_meta("skill_state", state)
	match state:
		"armed":
			btn.text = "%s · 选牌" % skill_name
			btn.add_theme_color_override("font_color", Color(0.14, 0.085, 0.025))
			btn.add_theme_color_override("font_hover_color", Color(0.10, 0.06, 0.02))
			btn.add_theme_color_override("font_pressed_color", Color(0.08, 0.05, 0.015))
			btn.add_theme_stylebox_override("normal", _pill_style(Color(1.0, 0.82, 0.45, 1.0), Color(1.0, 0.96, 0.80, 0.98), 2, 12))
			btn.add_theme_stylebox_override("hover", _pill_style(Color(1.0, 0.88, 0.56, 1.0), Color(1.0, 0.98, 0.88, 1.0), 2, 12))
			btn.add_theme_stylebox_override("pressed", _pill_style(Color(0.84, 0.66, 0.34, 1.0), Color(1.0, 0.90, 0.68, 1.0), 2, 12))
		"used":
			btn.text = "%s · 已发动" % skill_name
			btn.add_theme_color_override("font_color", Color(0.96, 1.0, 0.92))
			btn.add_theme_color_override("font_hover_color", Color(1.0, 1.0, 0.96))
			btn.add_theme_color_override("font_pressed_color", Color(0.90, 0.98, 0.88))
			btn.add_theme_stylebox_override("normal", _pill_style(Color(0.24, 0.52, 0.37, 0.98), Color(0.68, 0.94, 0.74, 0.96), 2, 12))
			btn.add_theme_stylebox_override("hover", _pill_style(Color(0.30, 0.60, 0.43, 1.0), Color(0.82, 1.0, 0.86, 1.0), 2, 12))
			btn.add_theme_stylebox_override("pressed", _pill_style(Color(0.19, 0.42, 0.30, 1.0), Color(0.62, 0.88, 0.68, 1.0), 2, 12))
		_:
			btn.text = "%s   Q" % skill_name
			btn.add_theme_color_override("font_color", Color(1.0, 0.90, 0.72))
			btn.add_theme_color_override("font_hover_color", Color(1.0, 0.96, 0.86))
			btn.add_theme_color_override("font_pressed_color", Color(0.92, 0.80, 0.62))
			btn.add_theme_stylebox_override("normal", _pill_style(Color(0.055, 0.065, 0.085, 0.88), Color(0.86, 0.70, 0.42, 0.88), 1, 12))
			btn.add_theme_stylebox_override("hover", _pill_style(Color(0.17, 0.13, 0.085, 0.96), Color(1.0, 0.86, 0.58, 1.0), 2, 12))
			btn.add_theme_stylebox_override("pressed", _pill_style(Color(0.10, 0.075, 0.05, 0.96), Color(0.82, 0.67, 0.42, 0.92), 1, 12))


func set_skill_state(skill_id: String, state: String) -> void:
	_apply_skill_button(skill_id, state)


func reset_skill_states() -> void:
	for skill_id in _skill_buttons.keys():
		_apply_skill_button(String(skill_id), "idle")


func skill_button(skill_id: String) -> Button:
	return _skill_buttons.get(skill_id) as Button


func skill_button_center(skill_id: String) -> Vector2:
	var btn := skill_button(skill_id)
	if btn == null:
		return Vector2.ZERO
	return btn.get_global_rect().get_center()


func _build_log_panel(ui_font: Font, bold_font: Font) -> void:
	_log_panel = PanelContainer.new()
	_log_panel.name = "LogPanel"
	_log_panel.position = Vector2(LOG_PANEL_X, LOG_PANEL_Y)
	_log_panel.size = Vector2(LOG_PANEL_WIDTH, LOG_PANEL_HEIGHT)
	_log_panel.custom_minimum_size = Vector2(LOG_PANEL_WIDTH, LOG_PANEL_HEIGHT)
	_log_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.070, 0.055, 0.042, 0.975)
	style.border_color = Color(0.30, 0.235, 0.16, 0.95)
	style.set_border_width_all(1)
	style.set_corner_radius_all(7)
	style.content_margin_left = 18.0
	style.content_margin_right = 8.0
	style.content_margin_top = 14.0
	style.content_margin_bottom = 12.0
	style.shadow_color = Color(0.0, 0.0, 0.0, 0.45)
	style.shadow_size = 10
	_log_panel.add_theme_stylebox_override("panel", style)
	add_child(_log_panel)

	var box := VBoxContainer.new()
	box.name = "LogBox"
	box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_theme_constant_override("separation", 8)
	_log_panel.add_child(box)

	var head := HBoxContainer.new()
	head.mouse_filter = Control.MOUSE_FILTER_IGNORE
	head.add_theme_constant_override("separation", 8)
	box.add_child(head)
	var title := Label.new()
	title.text = "日志"
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title.add_theme_font_override("font", bold_font)
	title.add_theme_font_size_override("font_size", 28)
	title.add_theme_color_override("font_color", Color(0.96, 0.91, 0.82))
	head.add_child(title)
	var badge := Label.new()
	badge.text = "MOCK · 实时追加"
	badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	badge.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	badge.add_theme_font_override("font", ui_font)
	badge.add_theme_font_size_override("font_size", 14)
	badge.add_theme_color_override("font_color", Color(0.80, 0.68, 0.46, 0.85))
	head.add_child(badge)

	var divider := ColorRect.new()
	divider.color = Color(0.36, 0.29, 0.20, 0.85)
	divider.custom_minimum_size = Vector2(0.0, 1.0)
	divider.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_child(divider)

	_log_label = RichTextLabel.new()
	_log_label.name = "LogText"
	_log_label.bbcode_enabled = true
	_log_label.scroll_active = true
	_log_label.scroll_following = true
	_log_label.fit_content = false
	_log_label.selection_enabled = false
	_log_label.focus_mode = Control.FOCUS_NONE
	_log_label.mouse_filter = Control.MOUSE_FILTER_STOP
	_log_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_log_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_log_label.custom_minimum_size = Vector2(0.0, 0.0)
	_log_label.add_theme_font_override("normal_font", ui_font)
	_log_label.add_theme_font_override("bold_font", bold_font)
	_log_label.add_theme_font_size_override("normal_font_size", 20)
	_log_label.add_theme_font_size_override("bold_font_size", 20)
	_log_label.add_theme_color_override("default_color", Color(0.78, 0.72, 0.62))
	_log_label.add_theme_constant_override("line_separation", 10)
	box.add_child(_log_label)

	var bar := _log_label.get_v_scroll_bar()
	bar.custom_minimum_size.x = 8.0
	var scroll_style := StyleBoxFlat.new()
	scroll_style.bg_color = Color(0.94, 0.86, 0.72, 0.05)
	scroll_style.set_corner_radius_all(4)
	var grabber := StyleBoxFlat.new()
	grabber.bg_color = Color(0.55, 0.44, 0.29, 0.92)
	grabber.set_corner_radius_all(4)
	bar.add_theme_stylebox_override("scroll", scroll_style)
	bar.add_theme_stylebox_override("grabber", grabber)
	bar.add_theme_stylebox_override("grabber_highlight", grabber)
	bar.add_theme_stylebox_override("grabber_pressed", grabber)


func _log_color(kind: String, text: String) -> String:
	match kind:
		"turn":
			return LOG_COLOR_TURN
		"system":
			return LOG_COLOR_SYSTEM
		"phase":
			return LOG_COLOR_PHASE
		"judge":
			return LOG_COLOR_JUDGE
		"skill":
			return LOG_COLOR_SKILL
		"damage", "dying", "death":
			return LOG_COLOR_DAMAGE
		"heal":
			return LOG_COLOR_HEAL
		"draw", "use", "respond", "equip", "discard", "obtain":
			return LOG_COLOR_OPPONENT_ACTION if text.begins_with("电脑") else LOG_COLOR_ACTION
	return LOG_COLOR_DEFAULT


func _render_log() -> void:
	if _log_label == null:
		return
	var lines := PackedStringArray()
	for entry in _log_entries:
		var kind := String(entry.get("kind", ""))
		var raw := String(entry.get("text", ""))
		var text := raw.replace("[", "[lb]")
		lines.append("[color=%s]%s[/color]" % [_log_color(kind, raw), text])
	_log_label.text = "\n".join(lines)


## Install the initial log (also remembered for reset_log()).
func set_log_entries(entries: Array) -> void:
	_initial_log = entries.duplicate(true)
	_log_entries = entries.duplicate(true)
	_render_log()


func reset_log() -> void:
	_log_entries = _initial_log.duplicate(true)
	_render_log()


func append_log_entry(kind: String, text: String) -> void:
	_log_entries.append({"kind": kind, "text": text})
	_render_log()


func log_line_count() -> int:
	return _log_entries.size()


func log_plain_text() -> String:
	return _log_label.get_parsed_text() if _log_label != null else ""


func log_scroll_bar() -> VScrollBar:
	return _log_label.get_v_scroll_bar()


func _build_tooltip(root: Control, ui_font: Font, bold_font: Font) -> void:
	_tooltip_panel = PanelContainer.new()
	_tooltip_panel.name = "InfoTooltip"
	_tooltip_panel.visible = false
	_tooltip_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tooltip_panel.z_index = 50
	_tooltip_panel.custom_minimum_size = Vector2(TOOLTIP_WIDTH, 0.0)
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.032, 0.044, 0.066, 0.955)
	style.border_color = Color(0.86, 0.70, 0.42, 0.82)
	style.set_border_width_all(1)
	style.set_corner_radius_all(13)
	style.content_margin_left = 22.0
	style.content_margin_right = 22.0
	style.content_margin_top = 12.0
	style.content_margin_bottom = 13.0
	style.shadow_color = Color(0.0, 0.0, 0.0, 0.58)
	style.shadow_size = 18
	style.shadow_offset = Vector2(0.0, 8.0)
	_tooltip_panel.add_theme_stylebox_override("panel", style)
	root.add_child(_tooltip_panel)

	_tooltip_content = VBoxContainer.new()
	_tooltip_content.name = "TooltipContent"
	_tooltip_content.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tooltip_content.add_theme_constant_override("separation", 4)
	_tooltip_panel.add_child(_tooltip_content)


func _make_tooltip_label(text: String, label_font: Font, font_size: int, color: Color) -> Label:
	var label := Label.new()
	label.text = text
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	label.add_theme_font_override("font", label_font)
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_color_override("font_color", color)
	return label


## Show (or rebuild) the hover information card. `data` is produced by mock_data.gd.
func show_tooltip(data: Dictionary) -> void:
	if _tooltip_panel == null:
		return
	for child in _tooltip_content.get_children():
		_tooltip_content.remove_child(child)
		child.queue_free()
	_tooltip_body_labels.clear()
	_last_tooltip = data.duplicate(true)
	var accent: Color = data.get("accent", GOLD_BRIGHT)

	var eyebrow_row := HBoxContainer.new()
	eyebrow_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	eyebrow_row.add_theme_constant_override("separation", 10)
	_tooltip_content.add_child(eyebrow_row)
	var swatch := ColorRect.new()
	swatch.color = accent
	swatch.custom_minimum_size = Vector2(5.0, 20.0)
	swatch.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	swatch.mouse_filter = Control.MOUSE_FILTER_IGNORE
	eyebrow_row.add_child(swatch)
	_tooltip_kind_label = _make_tooltip_label(String(data.get("kind", "")), _ui_font, 16, Color(0.88, 0.78, 0.60, 0.96))
	eyebrow_row.add_child(_tooltip_kind_label)

	_tooltip_title_label = _make_tooltip_label(String(data.get("title", "")), _bold_font, 29, Color(1.0, 0.94, 0.82))
	_tooltip_content.add_child(_tooltip_title_label)

	var sub_row := HBoxContainer.new()
	sub_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	sub_row.add_theme_constant_override("separation", 12)
	_tooltip_content.add_child(sub_row)
	_tooltip_subtitle_label = _make_tooltip_label(String(data.get("subtitle", "")), _ui_font, 17, accent.lightened(0.32))
	_tooltip_subtitle_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sub_row.add_child(_tooltip_subtitle_label)
	_tooltip_badge_label = _make_tooltip_label(String(data.get("badge", "")), _bold_font, 15, Color(1.0, 0.78, 0.40))
	_tooltip_badge_label.visible = String(data.get("badge", "")) != ""
	sub_row.add_child(_tooltip_badge_label)

	var divider := ColorRect.new()
	divider.color = Color(0.86, 0.70, 0.42, 0.30)
	divider.custom_minimum_size = Vector2(0.0, 1.0)
	divider.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tooltip_content.add_child(divider)
	var spacer := Control.new()
	spacer.custom_minimum_size = Vector2(0.0, 2.0)
	spacer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tooltip_content.add_child(spacer)

	for section in data.get("sections", []):
		var sec: Dictionary = section
		var heading := String(sec.get("heading", ""))
		if heading != "":
			var head_label := _make_tooltip_label(heading, _bold_font, 19, accent.lightened(0.42))
			_tooltip_content.add_child(head_label)
			var gap := Control.new()
			gap.custom_minimum_size = Vector2(0.0, 1.0)
			gap.mouse_filter = Control.MOUSE_FILTER_IGNORE
			_tooltip_content.add_child(gap)
		var body_text := String(sec.get("text", ""))
		if body_text != "":
			var body := _make_tooltip_label(body_text, _ui_font, 17, Color(0.94, 0.90, 0.82))
			body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			body.custom_minimum_size = Vector2(TOOLTIP_WIDTH - 46.0, 0.0)
			body.add_theme_constant_override("line_spacing", 3)
			_tooltip_content.add_child(body)
			_tooltip_body_labels.append(body_text)

	_tooltip_panel.visible = true
	_tooltip_visible = true
	_tooltip_panel.reset_size()


func hide_tooltip() -> void:
	_tooltip_visible = false
	if _tooltip_panel != null:
		_tooltip_panel.visible = false


## Keep the card next to the pointer, flipping to the other side near viewport edges.
func place_tooltip(anchor: Vector2) -> void:
	if _tooltip_panel == null or not _tooltip_panel.visible:
		return
	var raw_size := get_viewport().get_visible_rect().size
	if _hud_root != null and _hud_root.size.x > 1.0 and _hud_root.size.y > 1.0:
		raw_size = _hud_root.size
	# The HUD is laid out for the 1600x900 design viewport; headless runs report a square dummy viewport.
	var view_size := Vector2(minf(raw_size.x, 1600.0), minf(raw_size.y, 900.0))
	var ts := _tooltip_panel.size
	if ts.x < 1.0 or ts.y < 1.0:
		ts = _tooltip_panel.get_combined_minimum_size()
	var px := anchor.x + TOOLTIP_GAP
	if px + ts.x > view_size.x - TOOLTIP_MARGIN:
		px = anchor.x - ts.x - TOOLTIP_GAP
	var below_y := anchor.y + TOOLTIP_GAP - 10.0
	var above_y := anchor.y - ts.y - TOOLTIP_GAP - 4.0
	var fits_above := above_y >= TOOLTIP_MARGIN
	var py := below_y
	# For targets in the lower half of the table, prefer opening upward.
	if anchor.y > view_size.y * 0.55 and fits_above:
		py = above_y
	# Never let the card run into the bottom hand fan / hint strip: float it higher instead.
	var safe_bottom := minf(TOOLTIP_SAFE_BOTTOM, view_size.y - TOOLTIP_MARGIN)
	if py + ts.y > safe_bottom:
		var lifted := safe_bottom - ts.y
		if lifted >= TOOLTIP_MARGIN:
			py = lifted
		elif fits_above:
			py = above_y
	px = clampf(px, TOOLTIP_MARGIN, maxf(TOOLTIP_MARGIN, view_size.x - ts.x - TOOLTIP_MARGIN))
	py = clampf(py, TOOLTIP_MARGIN, maxf(TOOLTIP_MARGIN, view_size.y - ts.y - TOOLTIP_MARGIN))
	_tooltip_panel.position = Vector2(px, py)


func tooltip_snapshot() -> Dictionary:
	var body_text := ""
	for line in _tooltip_body_labels:
		if body_text != "":
			body_text += "\n"
		body_text += line
	return {
		"visible": _tooltip_visible and _tooltip_panel != null and _tooltip_panel.visible,
		"title": _tooltip_title_label.text if _tooltip_title_label != null else "",
		"kind": _tooltip_kind_label.text if _tooltip_kind_label != null else "",
		"subtitle": _tooltip_subtitle_label.text if _tooltip_subtitle_label != null else "",
		"badge": _tooltip_badge_label.text if _tooltip_badge_label != null else "",
		"body": body_text,
		"size": _tooltip_panel.size if _tooltip_panel != null else Vector2.ZERO,
		"position": _tooltip_panel.position if _tooltip_panel != null else Vector2.ZERO,
	}


func _add_fade(root: Control, top: bool) -> void:
	var gradient := Gradient.new()
	var dark := Color(0.006, 0.010, 0.018, 0.78)
	var clear := Color(0.006, 0.010, 0.018, 0.0)
	if top:
		gradient.set_color(0, dark)
		gradient.set_color(1, clear)
	else:
		gradient.set_color(0, clear)
		gradient.set_color(1, Color(0.006, 0.010, 0.018, 0.86))
	var tex := GradientTexture2D.new()
	tex.gradient = gradient
	tex.width = 8
	tex.height = 256
	tex.fill_from = Vector2(0.0, 0.0)
	tex.fill_to = Vector2(0.0, 1.0)
	var rect := TextureRect.new()
	rect.texture = tex
	rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	rect.stretch_mode = TextureRect.STRETCH_SCALE
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if top:
		rect.anchor_left = 0.0
		rect.anchor_right = 1.0
		rect.anchor_top = 0.0
		rect.anchor_bottom = 0.0
		rect.offset_top = 0.0
		rect.offset_bottom = 190.0
	else:
		rect.anchor_left = 0.0
		rect.anchor_right = 1.0
		rect.anchor_top = 1.0
		rect.anchor_bottom = 1.0
		rect.offset_top = -190.0
		rect.offset_bottom = 0.0
	rect.offset_left = 0.0
	rect.offset_right = 0.0
	root.add_child(rect)


func _make_button(text: String, primary: bool, bold_font: Font, min_size: Vector2) -> Button:
	var button := Button.new()
	button.text = text
	button.custom_minimum_size = min_size
	button.focus_mode = Control.FOCUS_NONE
	button.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	button.add_theme_font_override("font", bold_font)
	button.add_theme_font_size_override("font_size", 24)
	if primary:
		button.add_theme_color_override("font_color", Color(0.12, 0.08, 0.03))
		button.add_theme_color_override("font_hover_color", Color(0.10, 0.065, 0.02))
		button.add_theme_color_override("font_pressed_color", Color(0.08, 0.05, 0.015))
		button.add_theme_stylebox_override("normal", _pill_style(Color(0.88, 0.71, 0.42, 1.0), Color(1.0, 0.90, 0.70, 0.9), 1, 10))
		button.add_theme_stylebox_override("hover", _pill_style(Color(0.99, 0.83, 0.53, 1.0), Color(1.0, 0.95, 0.82, 1.0), 2, 10))
		button.add_theme_stylebox_override("pressed", _pill_style(Color(0.74, 0.58, 0.32, 1.0), Color(0.96, 0.84, 0.62, 1.0), 1, 10))
	else:
		button.add_theme_color_override("font_color", Color(1.0, 0.90, 0.72))
		button.add_theme_color_override("font_hover_color", Color(1.0, 0.95, 0.84))
		button.add_theme_color_override("font_pressed_color", Color(0.92, 0.80, 0.62))
		button.add_theme_stylebox_override("normal", _pill_style(Color(0.055, 0.065, 0.08, 0.78), Color(0.83, 0.68, 0.42, 0.75), 1, 10))
		button.add_theme_stylebox_override("hover", _pill_style(Color(0.17, 0.13, 0.085, 0.92), Color(1.0, 0.84, 0.55, 0.95), 2, 10))
		button.add_theme_stylebox_override("pressed", _pill_style(Color(0.10, 0.075, 0.05, 0.95), Color(0.82, 0.67, 0.42, 0.9), 1, 10))
	return button


func _pill_style(bg: Color, border: Color, border_width: int, radius: int) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = bg
	style.border_color = border
	style.set_border_width_all(border_width)
	style.set_corner_radius_all(radius)
	style.content_margin_left = 24.0
	style.content_margin_right = 24.0
	style.content_margin_top = 9.0
	style.content_margin_bottom = 9.0
	style.shadow_color = Color(0.0, 0.0, 0.0, 0.35)
	style.shadow_size = 8
	style.shadow_offset = Vector2(0.0, 3.0)
	return style


func set_status(layout_index: int, layout_total: int, layout_title: String, hand_count: int, note: String = "") -> void:
	var text := "◆  布局 %d / %d  ·  %s  ·  手牌 %d 张" % [layout_index + 1, layout_total, layout_title, hand_count]
	if note != "":
		text += "  ·  " + note
	_status_label.text = text


func set_hint(text: String, tone: String) -> void:
	_hint_label.text = text
	var color := INK
	match tone:
		"hover":
			color = Color(1.0, 0.93, 0.78)
		"selected":
			color = Color(1.0, 0.86, 0.56)
		"flip":
			color = Color(1.0, 0.78, 0.52)
		"play":
			color = Color(1.0, 0.88, 0.60)
		"skill":
			color = Color(0.72, 0.86, 1.0)
	_hint_label.add_theme_color_override("font_color", color)
