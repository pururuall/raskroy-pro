mod updater;

use raskroy_core::{
    calculate_cutting, CutConfig, CuttingAlgorithm, Part, RemnantType, Stock, StockPriorityMode,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StockDto {
    pub id: Option<String>,
    pub length: f64,
    pub quantity: Option<u32>,
    #[serde(default)]
    pub is_remnant: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PartDto {
    pub id: Option<String>,
    pub length: f64,
    pub quantity: u32,
    pub angle_left: Option<f32>,
    pub angle_right: Option<f32>,
    pub angle_extra_left: Option<f32>,
    pub angle_extra_right: Option<f32>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CutConfigDto {
    pub cut_width: f64,
    pub trim_left: f64,
    pub trim_right: f64,
    pub min_remnant: f64,
    pub two_profiles: bool,
    #[serde(default)]
    pub algorithm: CuttingAlgorithm,
    #[serde(default)]
    pub stock_priority: StockPriorityMode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlacedPartDto {
    pub part_id: Option<String>,
    pub length: f64,
    pub start_pos: f64,
    pub end_pos: f64,
    pub angle_left: Option<f32>,
    pub angle_right: Option<f32>,
    pub angle_extra_left: Option<f32>,
    pub angle_extra_right: Option<f32>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CuttingPatternDto {
    pub stock_length: f64,
    pub count: u32,
    pub parts: Vec<PlacedPartDto>,
    pub used_length: f64,
    pub remnant_length: f64,
    pub remnant_type: RemnantType,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanSummaryDto {
    pub total_parts_requested: u32,
    pub total_parts_placed: u32,
    pub total_stocks_used: u32,
    pub total_stock_length: f64,
    pub total_parts_length: f64,
    pub total_kerf_length: f64,
    pub total_reusable_length: f64,
    pub total_waste_length: f64,
    pub waste_percent: f64,
    pub efficiency_percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CuttingPlanDto {
    pub patterns: Vec<CuttingPatternDto>,
    pub unplaced: Vec<PartDto>,
    pub summary: PlanSummaryDto,
}

#[inline]
fn round2(val: f64) -> f64 {
    (val * 100.0).round() / 100.0
}

#[inline]
fn has_fraction(val: f64) -> bool {
    (val - val.round()).abs() > 1e-4
}

#[inline]
fn to_scaled_u32(val: f64, scale: f64) -> u32 {
    (val * scale).round().max(0.0) as u32
}

#[tauri::command]
fn calculate_cutting_plan(
    stocks: Vec<StockDto>,
    parts: Vec<PartDto>,
    config: CutConfigDto,
) -> Result<CuttingPlanDto, String> {
    let needs_precision = stocks.iter().any(|s| has_fraction(s.length))
        || parts.iter().any(|p| has_fraction(p.length))
        || has_fraction(config.cut_width)
        || has_fraction(config.trim_left)
        || has_fraction(config.trim_right)
        || has_fraction(config.min_remnant);

    let scale = if needs_precision { 100.0 } else { 1.0 };

    let scaled_stocks: Vec<Stock> = stocks
        .iter()
        .map(|s| Stock {
            id: s.id.clone(),
            length: to_scaled_u32(s.length, scale),
            quantity: s.quantity,
            is_remnant: s.is_remnant,
        })
        .collect();

    let scaled_parts: Vec<Part> = parts
        .iter()
        .map(|p| Part {
            id: p.id.clone(),
            length: to_scaled_u32(p.length, scale),
            quantity: p.quantity,
            angle_left: p.angle_left,
            angle_right: p.angle_right,
            angle_extra_left: p.angle_extra_left,
            angle_extra_right: p.angle_extra_right,
            label: p.label.clone(),
        })
        .collect();

    let scaled_config = CutConfig {
        cut_width: to_scaled_u32(config.cut_width, scale),
        trim_left: to_scaled_u32(config.trim_left, scale),
        trim_right: to_scaled_u32(config.trim_right, scale),
        min_remnant: to_scaled_u32(config.min_remnant, scale),
        two_profiles: config.two_profiles,
        algorithm: config.algorithm,
        stock_priority: config.stock_priority,
    };

    let plan = calculate_cutting(&scaled_stocks, &scaled_parts, &scaled_config)?;

    Ok(CuttingPlanDto {
        patterns: plan
            .patterns
            .into_iter()
            .map(|pat| CuttingPatternDto {
                stock_length: round2(pat.stock_length as f64 / scale),
                count: pat.count,
                parts: pat
                    .parts
                    .into_iter()
                    .map(|p| PlacedPartDto {
                        part_id: p.part_id,
                        length: round2(p.length as f64 / scale),
                        start_pos: round2(p.start_pos as f64 / scale),
                        end_pos: round2(p.end_pos as f64 / scale),
                        angle_left: p.angle_left,
                        angle_right: p.angle_right,
                        angle_extra_left: p.angle_extra_left,
                        angle_extra_right: p.angle_extra_right,
                        label: p.label,
                    })
                    .collect(),
                used_length: round2(pat.used_length as f64 / scale),
                remnant_length: round2(pat.remnant_length as f64 / scale),
                remnant_type: pat.remnant_type,
            })
            .collect(),
        unplaced: plan
            .unplaced
            .into_iter()
            .map(|p| PartDto {
                id: p.id,
                length: round2(p.length as f64 / scale),
                quantity: p.quantity,
                angle_left: p.angle_left,
                angle_right: p.angle_right,
                angle_extra_left: p.angle_extra_left,
                angle_extra_right: p.angle_extra_right,
                label: p.label,
            })
            .collect(),
        summary: PlanSummaryDto {
            total_parts_requested: plan.summary.total_parts_requested,
            total_parts_placed: plan.summary.total_parts_placed,
            total_stocks_used: plan.summary.total_stocks_used,
            total_stock_length: round2(plan.summary.total_stock_length as f64 / scale),
            total_parts_length: round2(plan.summary.total_parts_length as f64 / scale),
            total_kerf_length: round2(plan.summary.total_kerf_length as f64 / scale),
            total_reusable_length: round2(plan.summary.total_reusable_length as f64 / scale),
            total_waste_length: round2(plan.summary.total_waste_length as f64 / scale),
            waste_percent: plan.summary.waste_percent,
            efficiency_percent: plan.summary.efficiency_percent,
        },
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            calculate_cutting_plan,
            updater::get_app_version,
            updater::check_for_updates,
            updater::download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tauri_command_e2e() {
        let stocks = vec![StockDto {
            id: None,
            length: 6100.0,
            quantity: None,
            is_remnant: false,
        }];
        let parts = vec![
            PartDto {
                id: None,
                length: 2700.0,
                quantity: 37,
                angle_left: None,
                angle_right: None,
                angle_extra_left: None,
                angle_extra_right: None,
                label: None,
            },
            PartDto {
                id: None,
                length: 2400.0,
                quantity: 12,
                angle_left: None,
                angle_right: None,
                angle_extra_left: None,
                angle_extra_right: None,
                label: None,
            },
        ];
        let config = CutConfigDto {
            cut_width: 10.0,
            trim_left: 0.0,
            trim_right: 0.0,
            min_remnant: 1000.0,
            two_profiles: false,
            algorithm: CuttingAlgorithm::Auto,
            stock_priority: StockPriorityMode::MinTotalLength,
        };
        let plan = calculate_cutting_plan(stocks, parts, config).expect("Calculation failed");
        assert!(plan.summary.total_parts_placed == 49);
        assert!(plan.summary.total_stocks_used > 0);
    }

    #[test]
    fn test_fractional_001_precision() {
        let stocks = vec![StockDto {
            id: None,
            length: 6000.0,
            quantity: None,
            is_remnant: false,
        }];
        let parts = vec![PartDto {
            id: None,
            length: 1351.75,
            quantity: 2,
            angle_left: None,
            angle_right: None,
            angle_extra_left: None,
            angle_extra_right: None,
            label: Some("TEST".to_string()),
        }];
        let config = CutConfigDto {
            cut_width: 10.0,
            trim_left: 0.0,
            trim_right: 0.0,
            min_remnant: 1000.0,
            two_profiles: false,
            algorithm: CuttingAlgorithm::Auto,
            stock_priority: StockPriorityMode::MinTotalLength,
        };
        let plan = calculate_cutting_plan(stocks, parts, config).expect("Calculation failed");
        assert_eq!(plan.summary.total_parts_placed, 2);
        assert!((plan.patterns[0].parts[0].length - 1351.75).abs() < 1e-6);
        assert!((plan.summary.total_parts_length - 2703.5).abs() < 1e-6);
    }
}
