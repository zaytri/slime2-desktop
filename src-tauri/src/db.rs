use diesel::{Connection, SqliteConnection};
use tauri::AppHandle;

use crate::{file, get_app_handle};

const EMPTY_JSON: &str = "{}";

pub mod account;
pub mod accounts;
pub mod models;
pub mod schema;

pub fn establish_connection() -> SqliteConnection {
	let database_url = get_database_url();
	SqliteConnection::establish(&database_url).unwrap_or_else(|error| {
		panic!("Error connecting to {}: {}", database_url, error);
	})
}

// local SQLite db
fn get_database_url() -> String {
	let app_handle = get_app_handle();
	let config_path = file::config_path(app_handle);
	config_path
		.join("sqlite.db")
		.to_str()
		.expect(
			"Failed to convert path to [app_config]/config/sqlite.db into &str!",
		)
		.to_string()
}
