// Photos of wood shown where a product or cart line has no image of its own.
export const WOOD_PHOTOS = ['/wood1.png', '/wood2.png', '/wood3.png', '/wood4.png'];

/** A wood photo for the item at `index`, cycling through the set. */
export const woodPhoto = (index) => WOOD_PHOTOS[index % WOOD_PHOTOS.length];
