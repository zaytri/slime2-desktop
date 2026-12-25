import axios from 'axios';
import {
	type Account,
	deleteTokens,
	getTokens,
	setTokens,
	type Tokens,
} from '../../json/accounts';
import {
	TWITCH_BOT_SCOPES,
	TWITCH_CLIENT_ID,
	TWITCH_READ_SCOPES,
} from './twitchConstants';

const ONE_HOUR = 1000 * 60 * 60; // in milliseconds

const twitchAuthAxios = axios.create({
	baseURL: 'https://id.twitch.tv/oauth2',
});

const validationPromises = new Map<string, Promise<Tokens>>();

function accountScopes(type: Account['type']) {
	switch (type) {
		case 'read':
			return TWITCH_READ_SCOPES;
		case 'bot':
			return TWITCH_BOT_SCOPES;
		case 'mod':
		default:
			throw new Error('Unhandled account type!');
	}
}

export function isRejectedTokenError(error: unknown): boolean {
	// Invalid tokens get a 401 response
	// https://dev.twitch.tv/docs/authentication/refresh-tokens
	if (!axios.isAxiosError(error)) {
		return false;
	}
	return error.response?.status === 401;
}

// DCF = Device Code Grant Flow
// https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/#device-code-grant-flow

const twitchAuth = {
	async startDCF(type: Account['type']) {
		return twitchAuthAxios.post<{
			device_code: string;
			expires_in: number;
			interval: number;
			user_code: string;
			verification_uri: string;
		}>('/device', undefined, {
			params: {
				client_id: TWITCH_CLIENT_ID,
				scopes: accountScopes(type).join(' '),
			},
		});
	},

	async obtainDCFTokens(type: Account['type'], deviceCode: string) {
		return twitchAuthAxios.post<{
			access_token: string;
			refresh_token: string;
			expires_in: number;
			scope: string[];
			token_type: string;
		}>('/token', undefined, {
			params: {
				client_id: TWITCH_CLIENT_ID,
				scopes: accountScopes(type).join(' '),
				grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
				device_code: deviceCode,
			},
		});
	},

	async validateAccessToken(accessToken: string) {
		return twitchAuthAxios.get<{
			client_id: string;
			login: string;
			scopes: string[];
			user_id: string;
			expires_in: number;
		}>('/validate', {
			headers: {
				Authorization: `OAuth ${accessToken}`,
			},
		});
	},

	async refreshAccessToken(refreshToken: string) {
		return twitchAuthAxios.post<{
			access_token: string;
			refresh_token: string;
			scope: string[];
			token_type: string;
		}>('/token', undefined, {
			params: {
				client_id: TWITCH_CLIENT_ID,
				grant_type: 'refresh_token',
				refresh_token: refreshToken,
			},
		});
	},

	async getValidTokens(accountId: string): Promise<Tokens> {
		// ensures that access token refreshes never happen simultaneously
		const existingPromise = validationPromises.get(accountId);
		if (existingPromise) return existingPromise;

		async function validateToken(): Promise<Tokens> {
			// remove from validation promises map after 10 seconds
			setTimeout(() => {
				validationPromises.delete(accountId);
			}, 10 * 1000);

			// throws if tokens don't exist
			let tokens = await getTokens(accountId);

			// need to validate token every hour
			if (Date.now() - tokens.validatedAt > ONE_HOUR) {
				try {
					await twitchAuth.validateAccessToken(tokens.accessToken);
				} catch (error) {
					console.debug(
						`Twitch Access Token for ${accountId} no longer valid! Refreshing...`,
					);

					// access token might be expired, refresh it
					try {
						const { data } = await twitchAuth.refreshAccessToken(
							tokens.refreshToken,
						);

						tokens = await setTokens(
							accountId,
							data.access_token,
							data.refresh_token,
						);
					} catch (error) {
						console.error(`Twitch Access Token could not be refreshed!`, error);

						if (isRejectedTokenError(error)) {
							console.warn(`Twitch 401 rejected token, deleting`);
							deleteTokens(accountId);
						}

						throw error;
					}
				}
			}

			return tokens;
		}

		const promise = validateToken();
		validationPromises.set(accountId, promise);
		return promise;
	},
};

export default twitchAuth;
