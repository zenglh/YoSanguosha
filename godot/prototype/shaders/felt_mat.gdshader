// Procedural card-table felt: cool pool of light in the centre, darker rim, fine nap grain.
shader_type spatial;

uniform vec3 base_color : source_color = vec3(0.042, 0.185, 0.148);
uniform vec3 edge_color : source_color = vec3(0.016, 0.066, 0.064);
uniform float grain_strength = 0.022;

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void fragment() {
    vec2 uv = UV;
    vec2 centered = (uv - vec2(0.5, 0.52)) * vec2(1.0, 0.86);
    float r = length(centered) * 2.0;
    vec3 col = mix(base_color, edge_color, smoothstep(0.08, 0.95, r));
    float cloud = vnoise(uv * vec2(7.0, 4.5));
    col *= 0.90 + cloud * 0.20;
    float grain = hash21(floor(uv * vec2(1500.0, 960.0)));
    float nap = vnoise(vec2(uv.x * 420.0, uv.y * 70.0));
    col += (grain - 0.5) * grain_strength + (nap - 0.5) * grain_strength * 0.9;
    ALBEDO = max(col, vec3(0.0));
    ROUGHNESS = 0.94;
    SPECULAR = 0.18;
    METALLIC = 0.0;
}
