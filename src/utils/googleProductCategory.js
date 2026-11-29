export const googleProductCategory = (product) => {
  if (product.googleProductCategory) {
    if (!/^\d{1,10}$/.test(product.googleProductCategory)) throw new Error(`Invalid Google product category for ${product.name}`);
    return product.googleProductCategory;
  }
  const category = product.category.trim().toLowerCase();
  const name = product.name.trim().toLowerCase();
  if (category === 'wearables' || category === 'hair accessories') {
    if (/\bheadbands?\b/.test(name)) return '1662';
    if (category === 'wearables') return '166';
    if (/\bscrunchie(s)?\b/.test(name)) return '1483';
    if (/\b(hair clips?|bun pins?)\b/.test(name)) return '502988';
    return '171';
  }
  if (category === 'bags') return /\b(clutch|handbag|purse|tote)\b/.test(name) ? '3032' : null;
  if (category === 'charms & keychains') {
    if (/\bkeychains?\b/.test(name)) return '175';
    if (/\bbags?\b/.test(`${name} ${product.description.toLowerCase()}`)) return '6552';
    if (/\bhanging\b/.test(name) && /\bcar\b/.test(product.description.toLowerCase())) return '2495';
    return null;
  }
  if (category === 'toys') return '1253';
  if (category === 'anklets') return '189';
  if (category === 'brooches') return '197';
  if (category === 'decor') {
    if (/\bcoasters?\b/.test(name)) return '2363';
    if (/\bcurtain tiebacks?\b/.test(name)) return '6255';
    if (/\btrinket dish\b/.test(name)) return '6457';
    if (name === 'lotus flower decor') return '6265';
    if (name === 'crochet flower decor') return '6456';
    return '536';
  }
  return null;
};
