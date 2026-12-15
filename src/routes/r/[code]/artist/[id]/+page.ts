import { loadCatalogPage } from '../../../../../lib/client/catalog';
import type { ArtistPage } from '../../../../../lib/types';

export const load = ({ params, fetch, depends }) => {
	depends('catalog:artist');
	return { id: params.id, artist: loadCatalogPage<ArtistPage>(fetch, 'artist', params.id) };
};
