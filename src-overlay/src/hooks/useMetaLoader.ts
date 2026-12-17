import { useLoaderData } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { cacheBust, createDataUrl } from '../helpers/serverUrl';
import type { Meta } from '../helpers/widgetApi';

export default function useMetaLoader() {
	const { meta, widgetId } = useLoaderData({ from: '/$' });
	const loadingRef = useRef(true);
	const scriptsLoadedRef = useRef<Promise<void>>(Promise.resolve());

	useEffect(() => {
		if (!loadingRef.current) return;

		setTitle(meta);
		loadCSS(meta, widgetId);
		scriptsLoadedRef.current = loadJS(meta, widgetId);

		loadingRef.current = false;
	}, [meta, widgetId]);

	// resolves once the widget scripts have loaded, so the widget is only
	// registered with Slime2 after it has had the chance to add its listeners
	return scriptsLoadedRef;
}

// set tab title
function setTitle(meta: Meta) {
	let title = meta.name || 'Slime2 Overlay';
	if (meta.version) title = `${title} v${meta.version}`;
	if (meta.creator) title = `${title} by ${meta.creator}`;

	document.title = title;
}

function loadCSS(meta: Meta, widgetId: string) {
	meta.import?.css?.forEach(css => {
		const linkElement = document.createElement('link');
		linkElement.setAttribute('rel', 'stylesheet');
		linkElement.setAttribute('href', generateImportURL(css, widgetId));
		linkElement.setAttribute('type', 'text/css');
		document.head.appendChild(linkElement);
	});
}

// don't hold registration forever if a script hangs (e.g. a slow CDN)
const SCRIPT_LOAD_TIMEOUT_MS = 10 * 1000;

function loadJS(meta: Meta, widgetId: string) {
	const loaded = (meta.import?.js ?? []).map(js => {
		const scriptElement = document.createElement('script');

		if (typeof js === 'string') {
			scriptElement.src = generateImportURL(js, widgetId);
		} else {
			Object.entries(js).forEach(([attribute, value]) => {
				if (attribute === 'src') {
					scriptElement.src = generateImportURL(value, widgetId);
				} else {
					scriptElement.setAttribute(attribute, value);
				}
			});
		}

		// a failed script still counts as done, the widget just won't have it
		const done = new Promise<void>(resolve => {
			if (!scriptElement.src) return resolve();
			scriptElement.addEventListener('load', () => resolve(), { once: true });
			scriptElement.addEventListener('error', () => resolve(), { once: true });
			setTimeout(resolve, SCRIPT_LOAD_TIMEOUT_MS);
		});

		document.head.appendChild(scriptElement);
		return done;
	});

	return Promise.all(loaded).then(() => {});
}

function generateImportURL(fileName: string, widgetId: string) {
	const url =
		fileName.startsWith('http://') || fileName.startsWith('https://')
			? fileName
			: createDataUrl(widgetId, `core/${fileName}`);

	return cacheBust(url);
}
