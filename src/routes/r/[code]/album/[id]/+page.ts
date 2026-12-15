import { loadCatalogPage } from '../../../../../lib/client/catalog';
import type { AlbumPage } from '../../../../../lib/types';

export const load = ({ params, fetch, depends }) => {
	depends('catalog:album');
	return { id: params.id, album: loadCatalogPage<AlbumPage>(fetch, 'album', params.id) };
};
