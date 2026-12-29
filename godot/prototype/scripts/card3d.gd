extends Node3D
## One physical card: thin lacquer core + textured front/back quads + additive halo + warm rim light.
## Hand cards are interactive (hover lift/glow, select, flip). Static table cards reuse the same mesh.

const CARD_WIDTH := 1.0
const CARD_HEIGHT := 1.405
const CARD_DEPTH := 0.032
const HALO_SCALE := 1.62
const FLIP_DURATION := 0.46

const HOVER_GLOW := Color(1.0, 0.88, 0.62)
const SELECT_GLOW := Color(1.0, 0.72, 0.30)
const SKILL_HINT_GLOW := Color(1.0, 0.62, 0.30)
const BASE_EMISSION := 0.075

var card_id := ""
var display_name := ""
var card_kind := ""
var interactive := true

var hovered := false
var selected := false
## R4: soft warm rim used by the player skill (龙胆) when it asks for / marks a hand card.
var skill_hint := false
## Scripted mode: main.gd drives this card's transform (e.g. the confirmed play flight).
var free_mode := false
var manual_glow_target := 0.0
var manual_glow_color := HOVER_GLOW

## Pose supplied by the table layout (local to the hand anchor).
var rest_position := Vector3.ZERO
var rest_rotation := Vector3.ZERO
var hover_rotation := Vector3.ZERO
var selected_rotation := Vector3.ZERO
var hover_offset := Vector3(0.0, 0.32, 0.24)
var selected_offset := Vector3(0.0, 0.58, 0.46)

var _flipper: Node3D
var _face_mat: StandardMaterial3D
var _back_mat: StandardMaterial3D
var _halo_mat: ShaderMaterial
var _light: OmniLight3D
var _glow := 0.0
var _active_glow_color := HOVER_GLOW

var _flip_angle := 0.0
var _flip_from := 0.0
var _flip_target := 0.0
var _flip_time := 0.0
var _flip_active := false


func configure(p_id: String, p_name: String, p_kind: String, face_tex: Texture2D, back_tex: Texture2D, halo_shader: Shader) -> void:
	card_id = p_id
	display_name = p_name
	card_kind = p_kind

	_flipper = Node3D.new()
	_flipper.name = "Flipper"
	add_child(_flipper)

	var edge := StandardMaterial3D.new()
	edge.albedo_color = Color(0.24, 0.17, 0.09)
	edge.metallic = 0.72
	edge.roughness = 0.34
	var slab := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(CARD_WIDTH - 0.012, CARD_HEIGHT - 0.012, CARD_DEPTH - 0.008)
	slab.mesh = box
	slab.material_override = edge
	_flipper.add_child(slab)

	_face_mat = _make_face_material(face_tex)
	var face := MeshInstance3D.new()
	var face_quad := QuadMesh.new()
	face_quad.size = Vector2(CARD_WIDTH, CARD_HEIGHT)
	face.mesh = face_quad
	face.material_override = _face_mat
	face.position.z = CARD_DEPTH * 0.5
	_flipper.add_child(face)

	_back_mat = _make_face_material(back_tex)
	_back_mat.roughness = 0.62
	var back := MeshInstance3D.new()
	var back_quad := QuadMesh.new()
	back_quad.size = Vector2(CARD_WIDTH, CARD_HEIGHT)
	back.mesh = back_quad
	back.material_override = _back_mat
	back.position.z = -CARD_DEPTH * 0.5
	back.rotation.y = PI
	_flipper.add_child(back)

	_halo_mat = ShaderMaterial.new()
	_halo_mat.shader = halo_shader
	_halo_mat.set_shader_parameter("glow_color", HOVER_GLOW)
	_halo_mat.set_shader_parameter("intensity", 0.0)
	var halo := MeshInstance3D.new()
	var halo_quad := QuadMesh.new()
	halo_quad.size = Vector2(CARD_WIDTH * HALO_SCALE, CARD_HEIGHT * HALO_SCALE)
	halo.mesh = halo_quad
	halo.material_override = _halo_mat
	halo.position.z = -CARD_DEPTH * 0.5 - 0.02
	halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(halo)

	_light = OmniLight3D.new()
	_light.light_color = Color(1.0, 0.77, 0.46)
	_light.light_energy = 0.0
	_light.omni_range = 2.4
	_light.omni_attenuation = 1.6
	_light.light_specular = 0.4
	_light.position = Vector3(0.0, 0.32, 0.55)
	_light.shadow_enabled = false
	add_child(_light)


func _make_face_material(tex: Texture2D) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = tex
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	mat.roughness = 0.5
	mat.metallic = 0.0
	mat.metallic_specular = 0.38
	mat.emission_enabled = true
	mat.emission = Color(1.0, 0.82, 0.60)
	mat.emission_energy_multiplier = BASE_EMISSION
	return mat


func snap_to_rest() -> void:
	position = rest_position
	rotation = rest_rotation
	scale = Vector3.ONE


func set_hovered(value: bool) -> void:
	hovered = value


func set_selected(value: bool) -> void:
	selected = value


func set_skill_hint(value: bool) -> void:
	skill_hint = value


func is_face_down() -> bool:
	if _flip_active:
		return int(round(_flip_target / PI)) % 2 == 1
	return int(round(_flip_angle / PI)) % 2 == 1


func is_flipping() -> bool:
	return _flip_active


## Flip to the other side. Ignored while a flip is already running (debounces rapid double-clicks).
func toggle_flip() -> bool:
	if _flip_active:
		return false
	_flip_from = _flip_angle
	_flip_target = _flip_angle + PI
	_flip_time = 0.0
	_flip_active = true
	return true


func _advance_flip(delta: float) -> void:
	_flip_time += delta
	var p := clampf(_flip_time / FLIP_DURATION, 0.0, 1.0)
	var eased := p * p * (3.0 - 2.0 * p)
	_flip_angle = lerpf(_flip_from, _flip_target, eased)
	_flipper.rotation.y = _flip_angle
	if p >= 1.0:
		_flip_angle = _flip_target
		_flip_active = false
		if _flip_angle >= TAU - 0.0001:
			_flip_angle -= TAU
			_flip_from = _flip_angle
			_flip_target = _flip_angle
		_flipper.rotation.y = _flip_angle


## Add a crisp text layer printed on the card front (used by the procedural 兵粮寸断 face).
func add_face_label(text: String, label_font: Font, font_size: int, pixel_size: float, label_pos: Vector3, color: Color, outline_px := 0, outline_color := Color(0.0, 0.0, 0.0, 0.0), align := HORIZONTAL_ALIGNMENT_CENTER) -> Label3D:
	var label := Label3D.new()
	label.text = text
	label.font = label_font
	label.font_size = font_size
	label.pixel_size = pixel_size
	label.modulate = color
	label.outline_size = outline_px
	label.outline_modulate = outline_color
	label.horizontal_alignment = align
	label.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	label.position = Vector3(label_pos.x, label_pos.y, CARD_DEPTH * 0.5 + 0.0045 + label_pos.z)
	_flipper.add_child(label)
	return label


func set_static_brightness(energy: float) -> void:
	if _face_mat != null:
		_face_mat.emission_energy_multiplier = energy


## R3: gilded thickness rim for the opponent face-down hand fan so overlapping cards stay countable.
func set_gilded_edge(energy := 0.22) -> void:
	if _flipper == null or _flipper.get_child_count() == 0:
		return
	var slab := _flipper.get_child(0) as MeshInstance3D
	if slab == null:
		return
	var mat := slab.material_override as StandardMaterial3D
	if mat == null:
		return
	mat.albedo_color = Color(0.80, 0.62, 0.34)
	mat.metallic = 0.68
	mat.roughness = 0.30
	mat.emission_enabled = true
	mat.emission = Color(1.0, 0.68, 0.32)
	mat.emission_energy_multiplier = energy


func begin_free_flight(glow_target: float, glow_color: Color) -> void:
	free_mode = true
	hovered = false
	selected = false
	manual_glow_target = glow_target
	manual_glow_color = glow_color


func _apply_glow() -> void:
	_halo_mat.set_shader_parameter("glow_color", manual_glow_color if free_mode else _active_glow_color)
	_halo_mat.set_shader_parameter("intensity", _glow * 0.95)
	_light.light_energy = _glow * 0.38
	_face_mat.emission_energy_multiplier = BASE_EMISSION + _glow * 0.11
	_back_mat.emission_energy_multiplier = BASE_EMISSION + _glow * 0.06


func _process(delta: float) -> void:
	if not interactive:
		return
	if free_mode:
		_glow = lerpf(_glow, manual_glow_target, 1.0 - exp(-9.0 * delta))
		_apply_glow()
		return
	if _flip_active:
		_advance_flip(delta)

	var target_pos := rest_position
	var target_rot := rest_rotation
	var target_scale := Vector3.ONE
	var target_glow := 0.0
	var glow_color := HOVER_GLOW
	_active_glow_color = glow_color
	var speed := 11.0

	if selected:
		target_pos += selected_offset
		target_rot = selected_rotation
		target_scale = Vector3.ONE * 1.035
		target_glow = 0.74
		glow_color = SELECT_GLOW
		speed = 10.0
	elif hovered:
		target_pos += hover_offset
		target_rot = hover_rotation
		target_scale = Vector3.ONE * 1.028
		target_glow = 0.50
		glow_color = HOVER_GLOW
		speed = 14.0

	if skill_hint and target_glow < 0.30:
		target_glow = 0.30
		glow_color = SKILL_HINT_GLOW
		speed = maxf(speed, 13.0)

	if _flip_active:
		var flip_t := clampf(_flip_time / FLIP_DURATION, 0.0, 1.0)
		target_pos.y += sin(flip_t * PI) * 0.08

	var k := 1.0 - exp(-speed * delta)
	position = position.lerp(target_pos, k)
	rotation.x = lerp_angle(rotation.x, target_rot.x, k)
	rotation.y = lerp_angle(rotation.y, target_rot.y, k)
	rotation.z = lerp_angle(rotation.z, target_rot.z, k)
	scale = scale.lerp(target_scale, k)

	_glow = lerpf(_glow, target_glow, 1.0 - exp(-13.0 * delta))
	_active_glow_color = glow_color
	_apply_glow()
