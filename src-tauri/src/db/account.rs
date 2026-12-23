use crate::{
	get_app_state,
	secret::{delete_secret, get_secret, set_secret},
};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, time::Instant};

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Account {
	id: String,
	service_id: String,
	service: AccountService,
	username: String,
	display_name: String,
	image: String,
	scopes: Vec<String>,
	reauthorize: bool,

	#[serde(rename = "default")]
	default_account: bool,

	#[serde(rename = "type")]
	account_type: AccountType,

	// keys are widget IDs, values are indices
	#[serde(default)]
	widgets: HashMap<String, u8>,

	#[serde(skip)]
	tokens: Option<AccountTokens>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "lowercase")]
pub enum AccountService {
	Twitch,
	Youtube,
	Altstream,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "lowercase")]
pub enum AccountType {
	Read,
	Bot,
	Mod,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
struct AccountTokens {
	access_token: String,
	refresh_token: String,

	#[serde(skip)]
	validated_at: Option<Instant>,
}

impl Account {
	pub fn new(
		username: String,
		service: String,
		account_type: AccountType,
		service_id: String,
		display_name: String,
		image: String,
		scopes: Vec<String>,
		reauthorize: bool,
		default_account: bool,
	) {
	}

	pub fn generate_account_id(
		account_service: AccountService,
		account_type: AccountType,
		service_id: String,
	) -> String {
		format!(
			"{}_{}_{}",
			serde_variant::to_variant_name(&account_service).unwrap(),
			serde_variant::to_variant_name(&account_type).unwrap(),
			service_id
		)
	}

	pub async fn get_tokens(&mut self) -> Result<AccountTokens, String> {
		// check if account needs reauth
		if self.reauthorize {
			return Err(String::from(
				"Error: Attempted to retrieve account tokens while reauthorization is needed!",
			));
		}

		// check if tokens were already loaded in self
		if let Some(tokens) = &self.tokens {
			return Ok(tokens.clone());
		} else {
			// retrieve tokens from OS dependent secrets storage
			let app_state = get_app_state();
			let json_secret = match get_secret(app_state, &self.id) {
				Ok(secret) => secret,
				Err(error) => {
					self.reauthorize = true;
					return Err(format!(
						"Error retrieving token secret: {}",
						error
					));
				}
			};

			// convert secret JSON string
			match serde_json::from_str::<AccountTokens>(&json_secret) {
				Ok(parsed_secret) => {
					// save tokens in self and return tokens
					self.tokens = Some(parsed_secret.clone());
					return Ok(parsed_secret);
				}
				Err(error) => {
					self.reauthorize = true;
					return Err(format!(
						"Error parsing token secret: {}",
						error
					));
				}
			}
		}
	}

	pub async fn set_tokens(
		&mut self,
		access_token: String,
		refresh_token: String,
	) -> Result<(), String> {
		// save tokens in self
		let new_account_tokens = AccountTokens {
			access_token,
			refresh_token,
			validated_at: Some(Instant::now()),
		};
		self.tokens = Some(new_account_tokens.clone());

		// save tokens in OS dependent secrets storage (for persistence)
		let app_state = get_app_state();
		let json_tokens =
			match serde_json::to_string::<AccountTokens>(&new_account_tokens) {
				Ok(json_string) => json_string,
				Err(error) => {
					return Err(format!(
						"Error converting AccountTokens to string: {}",
						error
					));
				}
			};
		set_secret(app_state, &self.id, &json_tokens);

		Ok(())
	}

	pub async fn delete_tokens(&mut self) {
		// remove tokens from self
		self.tokens = None;

		// delete tokens in OS dependent secrets storage
		let app_state = get_app_state();
		delete_secret(app_state, &self.id);
	}
}
