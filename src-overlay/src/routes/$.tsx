import { createFileRoute } from '@tanstack/react-router';
import { isAxiosError } from 'axios';
import { z } from 'zod/mini';
import Widget from '../components/Widget';
import { getHtml, getMeta } from '../helpers/widgetApi';

const searchSchema = z.object({
	widgetId: z.catch(z.string(), ''),
	dark: z.catch(z.boolean(), false),
});

// OBS can load the browser source before Slime2 is running, so keep retrying
// while the server is unreachable (no response) instead of showing an error forever
async function retryWhileUnreachable<T>(fn: () => Promise<T>): Promise<T> {
	for (;;) {
		try {
			return await fn();
		} catch (error) {
			if (!isAxiosError(error) || error.response) throw error;
			await new Promise(resolve => setTimeout(resolve, 2000));
		}
	}
}

export const Route = createFileRoute('/$')({
	validateSearch: searchSchema,
	loaderDeps: ({ search }) => {
		return search;
	},
	loader: async ({ deps }) => {
		const { widgetId, dark } = deps;

		// get widget data
		const [html, meta] = await retryWhileUnreachable(() =>
			Promise.all([getHtml(widgetId), getMeta(widgetId)]),
		);

		// pass widget HTML to component
		return { html, meta, widgetId, dark };
	},
	component: Widget,
});
