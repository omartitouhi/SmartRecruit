// Runs in the page of the offer when the candidate clicks the extension, never before (activeTab).
// Returns only the offer: the selected text if any, else what the page says about the job, else its main content.
function readOffer() {
  const MAX = 28_000;
  const clean = (text) => (text ?? '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // innerText follows what is displayed; a text nobody can see is not the offer.
  const textOf = (element) => clean(element?.innerText ?? element?.textContent);

  function posting() {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        const items = [data].flat().flatMap((item) => [item, item?.['@graph'] ?? []].flat());
        const job = items.find((item) => [item?.['@type']].flat().includes('JobPosting'));
        if (job) return job;
      } catch {
        // Not valid JSON: the visible text is enough.
      }
    }
    return null;
  }

  /** The page of one job, not the search it was opened from. */
  function address() {
    const url = new URL(location.href);
    const job = url.searchParams.get('currentJobId');
    if (/(^|\.)linkedin\.com$/.test(url.hostname) && /^\d+$/.test(job ?? '')) return `https://www.linkedin.com/jobs/view/${job}/`;
    return url.href.slice(0, 2000);
  }

  const selected = clean(String(getSelection() ?? ''));
  const job = posting();
  const html = typeof job?.description === 'string' ? new DOMParser().parseFromString(job.description.replace(/<(br|\/p|\/li|\/div|\/h\d)[^>]*>/gi, '$&\n'), 'text/html') : null;
  const described = clean(html?.body.textContent);
  const panel = document.querySelector(
    '.jobs-search__job-details, .jobs-details, .job-view-layout, #jobsearch-ViewjobPaneWrapper, [itemtype*="JobPosting"], main, [role="main"], article');
  const place = [job?.jobLocation].flat()[0]?.address;
  const labels = [
    ['Poste', job?.title],
    ['Entreprise', typeof job?.hiringOrganization === 'string' ? job.hiringOrganization : job?.hiringOrganization?.name],
    ['Lieu', typeof place === 'string' ? place : place?.addressLocality],
  ].filter(([, value]) => typeof value === 'string' && value.trim());

  let text = selected.length >= 30 ? selected : described || textOf(panel) || textOf(document.body);
  if (selected.length < 30) text = [...labels.map(([name, value]) => `${name} : ${clean(value)}`), text].join('\n');
  return { url: address(), text: text.slice(0, MAX) };
}
