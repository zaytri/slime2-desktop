use std::collections::HashMap;

use crate::{
	db::account::Account,
	file::{config_path, load_json, queue_save_json},
	get_app_handle,
};

#[derive(Default)]
pub struct Accounts {
	map: HashMap<String, Account>,
}

impl Accounts {
	pub fn to_json_string(&self) -> String {
		match serde_json::to_string(&self.map) {
			Ok(json_string) => json_string,
			Err(error) => {
				log::error!(
					"Unable to convert accounts to JSON string! {}",
					error
				);
				return String::from("{}");
			}
		}
	}

	pub fn load(&mut self) {
		let path = accounts_path();
		let json_string = load_json(path.clone()).unwrap_or_else(|error| {
			log::error!(
				"Unable to load accounts JSON from path \"{}\": {}",
				path.display(),
				error
			);
			return String::from("{}");
		});
		match serde_json::from_str::<HashMap<String, Account>>(&json_string) {
			Ok(accounts_json) => {
				self.map.extend(accounts_json);
			}
			Err(error) => {
				log::error!("Error loading accounts: {}", error);
			}
		}
	}

	pub fn save(&self) {
		queue_save_json(self.to_json_string(), accounts_path());
	}

	pub fn get(&self, account_id: String) -> Option<&Account> {
		return self.map.get(&account_id);
	}
}

fn accounts_path() -> std::path::PathBuf {
	let app_handle = get_app_handle();
	return config_path(app_handle).join("accounts");
}
