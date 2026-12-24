/** ImgBB serves the same files from i.ibb.co and i.ibb.co.com. We keep one form: the only image host the client allows. */
export const toImgbbHost = (url: string) => url.replace(/^https:\/\/i\.ibb\.co\.com\//, "https://i.ibb.co/");
