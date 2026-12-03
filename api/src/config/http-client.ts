import axios, { AxiosRequestConfig } from "axios";

export function createHttpClient(options: Pick<AxiosRequestConfig, "baseURL" | "headers">) {
  const client = axios.create({ ...options, allowAbsoluteUrls: false, maxRedirects: 0 });

  client.interceptors.request.use((config) => {
    const path = config.url;
    if (!options.baseURL || config.baseURL !== options.baseURL) {
      throw new Error("Expected the configured Tiendanube base URL");
    }
    if (!path || path !== path.trim() || /^(?:[a-z][a-z\d+.-]*:|\/\/)|[\\\x00-\x1f]/i.test(path)) {
      throw new Error("Expected a relative Tiendanube request path");
    }
    return config;
  });
  return client;
}
