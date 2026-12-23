use serde::{Deserialize, Serialize};

use crate::{file, get_app_handle};

#[derive(Default, Debug, Deserialize, Serialize, Clone)]
pub struct AppSettings {
	dev_mode: bool,
	disable_animations: bool,
	log_widget_events: bool,
	json_migrated: bool,
}

impl AppSettings {
	pub fn load(&mut self) {
		let path = settings_path();
		let json_string =
			file::load_json(path.clone()).unwrap_or_else(|error| {
				log::error!(
					"Unable to load settings JSON from path \"{}\": {}",
					path.display(),
					error
				);
				return String::from("{}");
			});
		match serde_json::from_str::<AppSettings>(&json_string) {
			Ok(app_settings_from_json) => {
				self.update(app_settings_from_json);
			}

			Err(error) => {
				log::error!("Error loading app settings: {}", error);
			}
		}
	}

	pub fn to_json_string(&self) -> String {
		match serde_json::to_string(self) {
			Ok(json_string) => json_string,
			Err(error) => {
				log::error!(
					"Unable to convert app settings to JSON string! {}",
					error
				);
				return String::from("{}");
			}
		}
	}

	pub fn update(&mut self, new_app_settings: AppSettings) {
		new_app_settings.clone_into(self);
		self.save();
	}

	pub fn save(&self) {
		file::queue_save_json(self.to_json_string(), settings_path());
	}
}

fn settings_path() -> std::path::PathBuf {
	let app_handle = get_app_handle();
	return file::config_path(app_handle).join("settings");
}
