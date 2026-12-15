export const getBoundedMetaDescription = (value, limit = 155) => {
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  const prefix = text.slice(0, limit);
  const boundary = prefix.lastIndexOf(' ');
  return `${(boundary > 0 ? prefix.slice(0, boundary) : prefix.slice(0, limit - 1)).trimEnd()}…`;
};

export const getVariantMetaDescription = (productName, variantName, description) => {
  const variant = variantName.replace(/\s+/g, ' ').trim();
  if (!variant) return description;
  return getBoundedMetaDescription(`${productName} — ${variant}. ${description}`, 160);
};

export const getCollectionMetaDescription = (category, overview, descriptions) => {
  const text = overview.replace(/\s+/g, ' ').trim();
  if (text.length <= 155 && /[.!?]$/.test(text)) return text;
  const curated = descriptions[category];
  if (curated) {
    const clean = curated.replace(/\s+/g, ' ').trim();
    if (clean.length <= 155) return clean;
    const sentence = clean.match(/^.+?[.!?](?=\s|$)/)?.[0];
    if (sentence && sentence.length <= 155) return sentence;
    return getBoundedMetaDescription(clean);
  }
  const firstSentence = text.match(/^.+?[.!?](?=\s|$)/)?.[0];
  if (firstSentence && firstSentence.length <= 155) return firstSentence;
  return getBoundedMetaDescription(text);
};
