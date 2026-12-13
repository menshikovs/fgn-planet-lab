//! Cubic and skew-simplex gradient references adapted from the FGN applied study.
use crate::{seed_u64, Cache, Sampler};
use wasm_bindgen::prelude::*;

#[inline]
fn mix(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

#[inline]
fn fade(x: f64) -> f64 {
    x * x * x * (10. + x * (-15. + 6. * x))
}

#[inline]
fn sign(hash: u64) -> f64 {
    if hash & 1 == 1 {
        1.
    } else {
        -1.
    }
}

struct Layout<const N: usize> {
    axes: [u64; N],
    norm: f64,
    skew: f64,
    unskew: f64,
    dimension: usize,
}

impl<const N: usize> Layout<N> {
    fn new(dimension: usize) -> Self {
        let root = (dimension as f64 + 1.).sqrt();
        Self {
            axes: std::array::from_fn(|i| mix(i as u64 + 1)),
            norm: 1. / (dimension as f64).sqrt(),
            skew: 1. / (root + 1.),
            unskew: 1. / (root * (root + 1.)),
            dimension,
        }
    }

    fn perlin(&self, x: &[f64], seed: u64) -> f64 {
        let mut keys = [0i64; N];
        let mut t = [0.; N];
        let mut u = [0.; N];
        let mut low = [0.; N];
        let mut high = [0.; N];
        for (i, &v) in x.iter().enumerate() {
            let k = v.floor();
            keys[i] = k as i64;
            t[i] = v - k;
            u[i] = k + 1. - v;
            if t[i] <= 0.5 {
                high[i] = fade(t[i]);
                low[i] = 1. - high[i];
            } else {
                low[i] = fade(u[i]);
                high[i] = 1. - low[i];
            }
        }
        let mut total = 0.;
        let mut hashes = [0u64; N];
        let mut weights = [0.; N];
        // Gray order changes one bit at a time. Reuse the hash and weight prefix.
        for sequence in 0..1usize << self.dimension {
            let corner = sequence ^ (sequence >> 1);
            let first = if sequence == 0 {
                0
            } else {
                sequence.trailing_zeros() as usize
            };
            let mut hash = if first == 0 { seed } else { hashes[first - 1] };
            let mut weight = if first == 0 { 1. } else { weights[first - 1] };
            for i in first..self.dimension {
                let b = (corner >> i) & 1;
                hash = mix(hash ^ (keys[i] + b as i64) as u64);
                weight *= [low[i], high[i]][b];
                hashes[i] = hash;
                weights[i] = weight;
            }
            let mut dot = 0.;
            for i in 0..self.dimension {
                dot += sign(mix(hash ^ self.axes[i])) * [t[i], -u[i]][(corner >> i) & 1];
            }
            total += weight * dot;
        }
        total * self.norm
    }

    fn simplex(&self, x: &[f64], seed: u64) -> (f64, u8) {
        let skew = x.iter().sum::<f64>() * self.skew;
        let mut keys = [0i64; N];
        let mut order = [0usize; N];
        let mut delta = [0.; N];
        for (i, &v) in x.iter().enumerate() {
            keys[i] = (v + skew).floor() as i64;
            order[i] = i;
        }
        let range = ..self.dimension;
        let offset = keys[range].iter().map(|&k| k as f64).sum::<f64>() * self.unskew;
        for (i, &v) in x.iter().enumerate() {
            delta[i] = v - keys[i] as f64 + offset;
        }
        order[range].sort_unstable_by(|&i, &j| delta[j].total_cmp(&delta[i]).then(i.cmp(&j)));
        let mut active = 0u8;
        let mut sum = 0.;
        for j in 0..=self.dimension {
            let shift = j as f64 * self.unskew;
            let attenuation = 0.5
                - delta[range]
                    .iter()
                    .map(|&t| (t + shift).powi(2))
                    .sum::<f64>();
            if attenuation > 0. {
                active += 1;
                let hash = keys[range].iter().fold(seed, |h, &k| mix(h ^ k as u64));
                let dot: f64 = delta[range]
                    .iter()
                    .enumerate()
                    .map(|(i, &d)| sign(mix(hash ^ self.axes[i])) * (d + shift))
                    .sum();
                sum += attenuation.powi(4) * dot;
            }
            if j < self.dimension {
                keys[order[j]] += 1;
                delta[order[j]] -= 1.;
            }
        }
        (64. * sum * self.norm, active)
    }

    fn evaluate(
        &self,
        algorithm: Baseline,
        points: &[f64],
        seed: u64,
        out: &mut [f64],
        counts: &mut [u8],
    ) {
        for (i, point) in points.chunks_exact(self.dimension).enumerate() {
            match algorithm {
                Baseline::Perlin => out[i] = self.perlin(point, seed),
                Baseline::Simplex => (out[i], counts[i]) = self.simplex(point, seed),
            }
        }
    }
}

#[derive(Clone, Copy)]
enum Baseline {
    Perlin,
    Simplex,
}

#[wasm_bindgen]
pub struct GradientBaseline {
    algorithm: Baseline,
    seed: u64,
    active: Vec<u8>,
}

#[wasm_bindgen]
impl GradientBaseline {
    #[wasm_bindgen(constructor)]
    pub fn new(algorithm: &str, seed: &str) -> Result<Self, JsError> {
        let algorithm = match algorithm {
            "perlin" => Baseline::Perlin,
            "simplex" => Baseline::Simplex,
            _ => return Err(JsError::new("Unknown gradient baseline")),
        };
        let seed = seed_u64(seed).ok_or_else(|| JsError::new("Invalid unsigned 64-bit seed"))?;
        Ok(Self {
            algorithm,
            seed,
            active: Vec::new(),
        })
    }

    pub fn batch(&mut self, points: &[f64], dimension: usize) -> Result<Vec<f64>, JsError> {
        self.batch_repeated(points, dimension, 1)
    }

    pub fn batch_repeated(
        &mut self,
        points: &[f64],
        dimension: usize,
        trials: usize,
    ) -> Result<Vec<f64>, JsError> {
        if !(2..=16).contains(&dimension)
            || !points.len().is_multiple_of(dimension)
            || points.len() > 262_144
            || !(1..=64).contains(&trials)
            || points.iter().any(|&v| !(-1.0e12..1.0e12).contains(&v))
        {
            return Err(JsError::new("Invalid baseline batch"));
        }
        let count = points.len() / dimension;
        if matches!(self.algorithm, Baseline::Perlin) && (count << dimension) * trials > 8_388_608 {
            return Err(JsError::new("Perlin corner budget exceeded"));
        }
        let mut result = vec![0.; count];
        self.active.resize(count, 0);
        macro_rules! evaluate {
            ($n:literal) => {{
                let layout = Layout::<$n>::new(dimension);
                for _ in 0..trials {
                    layout.evaluate(
                        self.algorithm,
                        points,
                        self.seed,
                        &mut result,
                        &mut self.active,
                    );
                    std::hint::black_box(&result);
                }
            }};
        }
        match dimension {
            2 => evaluate!(2),
            3 => evaluate!(3),
            4 => evaluate!(4),
            _ => evaluate!(16),
        }
        Ok(result)
    }

    /// Positive-radius vertices for the last Simplex batch.
    pub fn active_counts(&self) -> Vec<u8> {
        self.active.clone()
    }
}

#[wasm_bindgen]
pub struct CacheBatch(Vec<Cache>);

#[wasm_bindgen]
impl CacheBatch {
    pub fn update(&mut self, axis: usize, values: &[f64]) -> Result<Vec<f64>, JsError> {
        if values.len() != self.0.len() {
            return Err(JsError::new("One update per point is required"));
        }
        self.0
            .iter_mut()
            .zip(values)
            .map(|(cache, &value)| {
                cache.update(axis, value)?;
                Ok(cache.value())
            })
            .collect()
    }
    pub fn rebuild_all(&mut self) {
        for cache in &mut self.0 {
            cache.rebuild();
        }
    }

    pub fn retained_bytes(&self) -> usize {
        self.0.iter().map(Cache::retained_bytes).sum()
    }
}

#[wasm_bindgen]
impl Sampler {
    pub fn cache_batch(&self, points: &[f64], dimension: usize) -> Result<CacheBatch, JsError> {
        if dimension == 0 || !points.len().is_multiple_of(dimension) || points.len() > 262_144 {
            return Err(JsError::new("Invalid cache batch"));
        }
        Ok(CacheBatch(
            points
                .chunks_exact(dimension)
                .map(|p| self.cache(p))
                .collect::<Result<_, _>>()?,
        ))
    }
}
