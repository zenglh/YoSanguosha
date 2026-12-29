extends Node3D
## General standee: turned pedestal + gold-framed portrait plaque that floats and breathes.
## The whole standee yaw-billboards toward the camera so the flat portrait keeps facing the viewer.

const HALO_SHADER := preload("res://shaders/card_halo.gdshader")
const PORTRAIT_ASPECT := 292.0 / 250.0
const FIGURE_BASE_Y := 0.24
const LIGHT_BASE_ENERGY := 0.11

var accent := Color(0.45, 0.70, 1.0)
var phase_offset := 0.0
var hover_focus := false

var _figure: Node3D
var _portrait_mat: StandardMaterial3D
var _halo_mat: ShaderMaterial
var _ring_mat: StandardMaterial3D
var _light: OmniLight3D
var _time := 0.0


func configure(portrait_tex: Texture2D, accent_color: Color, p_phase: float, title_text: String, name_font: Font, body_scale: float) -> void:
	accent = accent_color
	phase_offset = p_phase
	scale = Vector3.ONE * body_scale

	var lacquer := StandardMaterial3D.new()
	lacquer.albedo_color = Color(0.12, 0.08, 0.055)
	lacquer.metallic = 0.45
	lacquer.roughness = 0.32

	var bronze := StandardMaterial3D.new()
	bronze.albedo_color = Color(0.30, 0.205, 0.11)
	bronze.metallic = 0.72
	bronze.roughness = 0.34

	var gold := StandardMaterial3D.new()
	gold.albedo_color = Color(0.96, 0.76, 0.40)
	gold.metallic = 0.82
	gold.roughness = 0.27
	gold.emission_enabled = true
	gold.emission = Color(1.0, 0.62, 0.28)
	gold.emission_energy_multiplier = 0.10

	var gold_bright := gold.duplicate() as StandardMaterial3D
	gold_bright.albedo_color = Color(1.0, 0.84, 0.52)
	gold_bright.emission_energy_multiplier = 0.22
	gold_bright.roughness = 0.22

	_ring_mat = StandardMaterial3D.new()
	_ring_mat.albedo_color = accent.darkened(0.25)
	_ring_mat.metallic = 0.15
	_ring_mat.roughness = 0.28
	_ring_mat.emission_enabled = true
	_ring_mat.emission = accent
	_ring_mat.emission_energy_multiplier = 0.5

	# --- pedestal (stays planted on the mat) ---
	var lower := CylinderMesh.new()
	lower.top_radius = 0.80
	lower.bottom_radius = 0.92
	lower.height = 0.16
	lower.radial_segments = 64
	lower.rings = 1
	_add_mesh(self, lower, lacquer, Vector3(0.0, 0.08, 0.0))

	var upper := CylinderMesh.new()
	upper.top_radius = 0.70
	upper.bottom_radius = 0.77
	upper.height = 0.075
	upper.radial_segments = 64
	upper.rings = 1
	_add_mesh(self, upper, bronze, Vector3(0.0, 0.1975, 0.0))

	var gold_band := TorusMesh.new()
	gold_band.inner_radius = 0.868
	gold_band.outer_radius = 0.906
	gold_band.rings = 72
	gold_band.ring_segments = 16
	_add_mesh(self, gold_band, gold, Vector3(0.0, 0.052, 0.0))

	var accent_ring := TorusMesh.new()
	accent_ring.inner_radius = 0.668
	accent_ring.outer_radius = 0.708
	accent_ring.rings = 72
	accent_ring.ring_segments = 16
	_add_mesh(self, accent_ring, _ring_mat, Vector3(0.0, 0.2385, 0.0))

	# --- floating figure ---
	_figure = Node3D.new()
	_figure.name = "Figure"
	_figure.position = Vector3(0.0, FIGURE_BASE_Y, 0.0)
	add_child(_figure)

	var w := 1.62
	var h := w * PORTRAIT_ASPECT
	var cy := 0.24 + h * 0.5
	var frame_ext := 0.10

	_halo_mat = ShaderMaterial.new()
	_halo_mat.shader = HALO_SHADER
	_halo_mat.set_shader_parameter("glow_color", accent)
	_halo_mat.set_shader_parameter("intensity", 0.10)
	var aura := MeshInstance3D.new()
	var aura_quad := QuadMesh.new()
	aura_quad.size = Vector2((w + 0.30) * 1.62, (h + 0.30) * 1.62)
	aura.mesh = aura_quad
	aura.material_override = _halo_mat
	aura.position = Vector3(0.0, cy, -0.075)
	aura.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_figure.add_child(aura)

	var board_mesh := BoxMesh.new()
	board_mesh.size = Vector3(w + 0.20, h + 0.20, 0.085)
	_add_mesh(_figure, board_mesh, lacquer, Vector3(0.0, cy, 0.0))

	_portrait_mat = StandardMaterial3D.new()
	_portrait_mat.albedo_texture = portrait_tex
	_portrait_mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	_portrait_mat.roughness = 0.6
	_portrait_mat.metallic_specular = 0.25
	_portrait_mat.emission_enabled = true
	_portrait_mat.emission = Color(1.0, 0.90, 0.78)
	_portrait_mat.emission_energy_multiplier = 0.10
	var portrait_quad := QuadMesh.new()
	portrait_quad.size = Vector2(w, h)
	var portrait := _add_mesh(_figure, portrait_quad, _portrait_mat, Vector3(0.0, cy, 0.046))
	portrait.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

	# Gold bezel around the painting.
	var bar_tb := BoxMesh.new()
	bar_tb.size = Vector3(w + 0.26, 0.06, 0.085)
	_add_mesh(_figure, bar_tb, gold, Vector3(0.0, cy + h * 0.5 + frame_ext, 0.04))
	_add_mesh(_figure, bar_tb, gold, Vector3(0.0, cy - h * 0.5 - frame_ext, 0.04))
	var bar_lr := BoxMesh.new()
	bar_lr.size = Vector3(0.06, h + 0.26, 0.085)
	_add_mesh(_figure, bar_lr, gold, Vector3(w * 0.5 + frame_ext, cy, 0.04))
	_add_mesh(_figure, bar_lr, gold, Vector3(-w * 0.5 - frame_ext, cy, 0.04))

	var stud := SphereMesh.new()
	stud.radius = 0.055
	stud.height = 0.11
	stud.radial_segments = 16
	stud.rings = 8
	for sx in [-1.0, 1.0]:
		for sy in [-1.0, 1.0]:
			_add_mesh(_figure, stud, gold_bright, Vector3(sx * (w * 0.5 + frame_ext), cy + sy * (h * 0.5 + frame_ext), 0.088))

	var gem := SphereMesh.new()
	gem.radius = 0.072
	gem.height = 0.144
	gem.radial_segments = 20
	gem.rings = 10
	_add_mesh(_figure, gem, _ring_mat, Vector3(0.0, cy + h * 0.5 + frame_ext, 0.104))

	# Floating nameplate in front of the pedestal.
	var tag := Label3D.new()
	tag.text = title_text
	tag.font = name_font
	tag.font_size = 112
	tag.pixel_size = 0.00192
	tag.modulate = Color(1.0, 0.94, 0.82)
	tag.outline_size = 16
	tag.outline_modulate = Color(0.055, 0.035, 0.025, 0.98)
	tag.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	tag.position = Vector3(0.0, 0.132, 1.03)
	add_child(tag)

	_light = OmniLight3D.new()
	_light.light_color = accent.lightened(0.25)
	_light.light_energy = LIGHT_BASE_ENERGY
	_light.omni_range = 2.4
	_light.omni_attenuation = 1.5
	_light.light_specular = 0.4
	_light.position = Vector3(0.0, 0.24, 0.78)
	_light.shadow_enabled = false
	add_child(_light)


func _add_mesh(parent: Node3D, mesh: Mesh, material: Material, mesh_pos: Vector3) -> MeshInstance3D:
	var node := MeshInstance3D.new()
	node.mesh = mesh
	node.material_override = material
	node.position = mesh_pos
	parent.add_child(node)
	return node


func set_hover_focus(value: bool) -> void:
	hover_focus = value


func face_camera(camera_pos: Vector3, delta: float, snap := false) -> void:
	var d := camera_pos - global_position
	d.y = 0.0
	if d.length_squared() < 0.0001:
		return
	var target_yaw := atan2(d.x, d.z)
	if snap:
		rotation.y = target_yaw
	else:
		rotation.y = lerp_angle(rotation.y, target_yaw, 1.0 - exp(-5.0 * delta))


func _process(delta: float) -> void:
	if _figure == null:
		return
	_time += delta
	var t := _time + phase_offset
	var bob := sin(t * 1.15) * 0.038
	var breath := sin(t * 1.55 + 0.7) * 0.5 + 0.5
	_figure.position.y = FIGURE_BASE_Y + bob
	_figure.scale = Vector3(1.0 + breath * 0.004, 1.0 + breath * 0.008, 1.0)
	var focus := 1.0 if hover_focus else 0.0
	_portrait_mat.emission_energy_multiplier = 0.09 + breath * 0.075 + focus * 0.06
	_halo_mat.set_shader_parameter("intensity", 0.07 + breath * 0.055 + focus * 0.16)
	_ring_mat.emission_energy_multiplier = 0.36 + breath * 0.22 + focus * 0.16
	_light.light_energy = LIGHT_BASE_ENERGY * (0.82 + breath * 0.28 + focus * 0.25)
