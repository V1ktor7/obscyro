/** @type {import('next').NextConfig} */
const nextConfig = {
  // The commit this was built from: a page left open learns from it that a newer one is online.
  env: { NEXT_PUBLIC_BUILD: process.env.VERCEL_GIT_COMMIT_SHA ?? "" },
  async redirects() {
    // The console had three pages with nothing behind them but a "coming soon"
    // panel. Access and invoicing are arranged with each organisation, so these
    // addresses lead back to the overview.
    //
    // Here rather than in the pages: the console checks the session before it
    // renders anything, so a redirect inside a page never ran for someone not
    // signed in, and the address stayed on an empty screen.
    return [
      ...["billing", "settings", "usage"].map((page) => ({
        source: `/app/${page}`,
        destination: "/app",
        permanent: false,
      })),
      // The Scenarios page is gone: a scenario is a mode of the network map.
      // Next carries the query along, so a saved link keeps its project.
      { source: "/studio/simulation", destination: "/studio/command", permanent: false },
      // The old flow canvas is gone: data is prepared in Data, Builder.
      { source: "/studio/workspace", destination: "/studio/pipelines", permanent: false },
      // An event is set on the timeline of the network map, in its Scenario mode; the views are kept in Analysis.
      { source: "/studio/events", destination: "/studio/command", permanent: false },
      { source: "/studio/profiles", destination: "/studio/command", permanent: false },
      { source: "/studio/dashboards", destination: "/studio/analysis", permanent: false },
      // Data comes in through Sources and Syncs, and its health is one page.
      { source: "/studio/parser", destination: "/studio/sources", permanent: false },
      { source: "/studio/quality", destination: "/studio/flux", permanent: false },
      // Its page on the site was renamed with it, and search engines hold the old address.
      { source: "/features/dashboards", destination: "/features/analysis", permanent: true },
    ];
  },
};

export default nextConfig;
