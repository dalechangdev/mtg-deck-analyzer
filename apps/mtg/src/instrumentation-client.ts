import { trackFetch } from "@/lib/request-activity";

window.fetch = trackFetch(window.fetch.bind(window), window.location.origin);
