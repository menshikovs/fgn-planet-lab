mod baselines;
use factorized_noise::{
    OctonionCache, OctonionNoise, QuaternionCache, QuaternionNoise, ScalarCache, ScalarNoise,
};
use wasm_bindgen::prelude::*;

#[derive(Clone)]
enum Noise {
    Scalar(ScalarNoise),
    Quaternion(QuaternionNoise),
    Octonion(OctonionNoise),
}
#[derive(Clone)]
enum Point {
    Scalar(ScalarCache),
    Quaternion(QuaternionCache),
    Octonion(OctonionCache),
}

macro_rules! call {
    ($value:expr, $kind:ident, $method:ident $(, $arg:expr)* $(,)?) => {
        match $value {
            $kind::Scalar(x) => x.$method($($arg),*),
            $kind::Quaternion(x) => x.$method($($arg),*),
            $kind::Octonion(x) => x.$method($($arg),*),
        }
    };
}
fn js(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

fn seed_u64(text: &str) -> Option<u64> {
    if let Some(hex) = text.strip_prefix("0x").or_else(|| text.strip_prefix("0X")) {
        if hex.is_empty() || hex.len() > 16 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        u64::from_str_radix(hex, 16).ok()
    } else {
        if text.is_empty() || text.len() > 20 || !text.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        text.parse().ok()
    }
}

#[wasm_bindgen]
pub struct Sampler(Noise);
#[wasm_bindgen]
impl Sampler {
    #[wasm_bindgen(constructor)]
    pub fn new(model: &str, seed: &str, rank: usize) -> Result<Sampler, JsError> {
        let seed = seed_u64(seed)
            .ok_or_else(|| JsError::new("Expected an unsigned 64-bit decimal or hex seed"))?;
        let noise = match model {
            "scalar" => Noise::Scalar(ScalarNoise::new(seed, rank).map_err(js)?),
            "quaternion" => Noise::Quaternion(QuaternionNoise::new(seed, rank).map_err(js)?),
            "octonion" if rank == 1 => Noise::Octonion(OctonionNoise::new(seed)),
            "octonion" => return Err(JsError::new("Octonion Tree supports rank one only")),
            _ => return Err(JsError::new("Unknown FGN architecture")),
        };
        Ok(Self(noise))
    }
    pub fn sample(&self, point: &[f64]) -> Result<f64, JsError> {
        call!(&self.0, Noise, sample, point).map_err(js)
    }
    pub fn batch(&self, points: &[f64], dimension: usize) -> Result<Vec<f64>, JsError> {
        call!(&self.0, Noise, sample_batch, points, dimension).map_err(js)
    }
    pub fn gradient(&self, point: &[f64]) -> Result<Vec<f64>, JsError> {
        call!(&self.0, Noise, gradient, point).map_err(js)
    }
    pub fn gradient_batch(&self, points: &[f64], dimension: usize) -> Result<Vec<f64>, JsError> {
        Ok(
            call!(&self.0, Noise, value_gradient_batch, points, dimension)
                .map_err(js)?
                .1,
        )
    }
    pub fn cache(&self, point: &[f64]) -> Result<Cache, JsError> {
        let inner = match &self.0 {
            Noise::Scalar(x) => Point::Scalar(x.create_cache(point).map_err(js)?),
            Noise::Quaternion(x) => Point::Quaternion(x.create_cache(point).map_err(js)?),
            Noise::Octonion(x) => Point::Octonion(x.create_cache(point).map_err(js)?),
        };
        Ok(Cache(inner))
    }
    pub fn batch_repeated(
        &self,
        points: &[f64],
        dimension: usize,
        trials: usize,
    ) -> Result<Vec<f64>, JsError> {
        if !(1..=64).contains(&trials) {
            return Err(JsError::new("Invalid trial count"));
        }
        let mut result = Vec::new();
        for _ in 0..trials {
            result = self.batch(points, dimension)?;
        }
        Ok(result)
    }
}
#[wasm_bindgen(js_name = ScalarNoise)]
pub fn scalar_noise(seed: &str, rank: usize) -> Result<Sampler, JsError> {
    Sampler::new("scalar", seed, rank)
}
#[wasm_bindgen(js_name = QuaternionNoise)]
pub fn quaternion_noise(seed: &str, rank: usize) -> Result<Sampler, JsError> {
    Sampler::new("quaternion", seed, rank)
}
#[wasm_bindgen(js_name = OctonionNoise)]
pub fn octonion_noise(seed: &str) -> Result<Sampler, JsError> {
    Sampler::new("octonion", seed, 1)
}

#[wasm_bindgen]
pub struct Cache(Point);
#[wasm_bindgen]
impl Cache {
    pub fn value(&self) -> f64 {
        call!(&self.0, Point, value)
    }
    pub fn update(&mut self, axis: usize, value: f64) -> Result<(), JsError> {
        call!(&mut self.0, Point, update, axis, value).map_err(js)
    }
    pub fn update_many(&mut self, axes: &[u32], values: &[f64]) -> Result<(), JsError> {
        if axes.len() != values.len() {
            return Err(JsError::new("Different axis and value counts"));
        }
        let edits: Vec<_> = axes
            .iter()
            .zip(values)
            .map(|(&a, &v)| (a as usize, v))
            .collect();
        call!(&mut self.0, Point, update_many, &edits).map_err(js)
    }
    pub fn rebuild(&mut self) {
        call!(&mut self.0, Point, rebuild);
    }
    pub fn reset(&mut self, point: &[f64]) -> Result<(), JsError> {
        call!(&mut self.0, Point, reset, point).map_err(js)
    }
    pub fn coordinates(&self) -> Vec<f64> {
        call!(&self.0, Point, point).to_vec()
    }
    pub fn retained_bytes(&self) -> usize {
        call!(&self.0, Point, retained_bytes)
    }
    pub fn clone_cache(&self) -> Cache {
        Cache(self.0.clone())
    }
}

#[wasm_bindgen]
pub fn copy_f64(input: Vec<f64>) -> Vec<f64> {
    input
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_seed_endpoints() {
        assert_eq!(seed_u64("18446744073709551615"), Some(u64::MAX));
        assert_eq!(seed_u64("0xffffffffffffffff"), Some(u64::MAX));
        assert_eq!(seed_u64("18446744073709551616"), None);
        assert_eq!(seed_u64("+123"), None);
        assert_eq!(seed_u64("0x"), None);
    }
    #[test]
    fn batch_gradient_and_cache_match_across_architectures() {
        for model in ["scalar", "quaternion", "octonion"] {
            let noise = Sampler::new(model, "42", if model == "octonion" { 1 } else { 4 }).unwrap();
            let p = [0.137, 0.271, 0.419];
            let fresh = noise.sample(&p).unwrap();
            assert_eq!(noise.batch(&p, 3).unwrap(), [fresh]);
            assert_eq!(
                noise.gradient(&p).unwrap(),
                noise.gradient_batch(&p, 3).unwrap()
            );
            let mut c = noise.cache(&p).unwrap();
            let old = c.clone_cache();
            c.update(1, -0.6).unwrap();
            assert!((c.value() - noise.sample(&[p[0], -0.6, p[2]]).unwrap()).abs() < 1e-12);
            assert!((old.value() - fresh).abs() < 1e-12);
            c.rebuild();
            c.reset(&p).unwrap();
            assert!((c.value() - fresh).abs() < 1e-12);
        }
    }
    #[test]
    fn authoritative_scalar_reference() {
        assert!(
            (scalar_noise("42", 4)
                .unwrap()
                .sample(&[0.137, 0.271, 0.419])
                .unwrap()
                - 0.2768263850384108)
                .abs()
                < 1e-12
        );
    }
}
