// Additive rounded-rectangle aura drawn on a quad 1.62x larger than the card/frame, placed behind it.
// The opaque object hides the centre; only a soft rounded falloff around the silhouette shows.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

uniform vec4 glow_color : source_color = vec4(1.0, 0.78, 0.36, 1.0);
uniform float intensity : hint_range(0.0, 8.0) = 0.0;
// Silhouette half-extent and corner radius in the normalised [-1, 1] quad space.
uniform float box_half : hint_range(0.0, 1.0) = 0.607;
uniform float corner_radius : hint_range(0.0, 0.5) = 0.075;

void fragment() {
    vec2 p = abs(UV - vec2(0.5)) * 2.0;
    vec2 q = p - vec2(box_half - corner_radius);
    float sd = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - corner_radius;
    float d = max(sd, 0.0);
    float falloff = exp(-d * 7.0);
    float rim = exp(-d * 21.0);
    // Make sure the glow reaches zero before the quad border so no hard rectangle shows.
    float fade = smoothstep(1.0, 0.80, max(p.x, p.y));
    ALBEDO = glow_color.rgb * intensity * (falloff * 0.50 + rim * 0.80) * fade;
    ALPHA = 1.0;
}
