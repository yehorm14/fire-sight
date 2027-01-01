/** A name as it is searched: "St. Helens" as "st helens" and "Ynys Môn" as "ynys mon", whatever its case, accents, dots, commas, apostrophes and hyphens, and "&" as "and". */
export const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f.,'’]/g, '').replace(/&/g, ' and ').replace(/[-\s]+/g, ' ').trim().toLowerCase();
