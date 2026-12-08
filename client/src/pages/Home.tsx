import Hero from '../components/sections/Hero';
import ProductOverview from '../components/sections/ProductOverview';
import HowItWorks from '../components/sections/HowItWorks';
import ReportPreview from '../components/sections/ReportPreview';

/** The landing page's sections; the closing call to action lives in the footer's first row. */
export default function Home() {
  return (
    <main id="top">
      <Hero />
      <ProductOverview />
      <HowItWorks />
      <ReportPreview />
    </main>
  );
}
