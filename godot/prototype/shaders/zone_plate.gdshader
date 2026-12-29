// Soft dark rounded tray plate with a thin light rim, used behind equipment / judgment cards.
// Unshaded and translucent so the crisp grouping stays readable while the cards in front keep full 3D light and thickness.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

uniform vec4 fill_color : source_color = vec4(0.030, 0.048, 0.070, 0.80);
uniform vec4 border_color : source_color = vec4(0.88, 0.72, 0.44, 0.58);
uniform vec2 quad_size = vec2(1.0, 1.0);
uniform float radius = 0.11;
uniform float border_width = 0.016;

void fragment() {
    vec2 p = (UV - vec2(0.5)) * quad_size;
    vec2 b = quad_size * 0.5 - vec2(radius);
    vec2 q = abs(p) - b;
    float sd = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - radius;
    float aa = max(fwidth(sd) * 1.25, 0.0008);
    float inside = 1.0 - smoothstep(-aa, aa, sd);
    if (inside < 0.002) {
        discard;
    }
    // Bright rim hugging the inside of the rounded outline.
    float rim = smoothstep(-border_width - aa, -border_width + aa, sd);
    vec3 fill = fill_color.rgb * (0.92 + 0.16 * (1.0 - UV.y));
    vec3 col = mix(fill, border_color.rgb, rim * 0.92);
    float alpha = mix(fill_color.a, border_color.a, rim);
    ALBEDO = col;
    ALPHA = alpha * inside;
}
