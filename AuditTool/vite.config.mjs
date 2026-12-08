import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { isProxyRequest, handleProxyRequest } = require('./proxy.js');
const { isSizesRequest, handleSizesRequest } = require('./sizes-api.js');
const { isBuildsRequest, handleBuildsRequest } = require('./builds-api.js');

function auditProxy() {
    const middleware = (req, res, next) => {
        if (isProxyRequest(req)) return handleProxyRequest(req, res);
        if (isSizesRequest(req)) return handleSizesRequest(req, res);
        if (isBuildsRequest(req)) return handleBuildsRequest(req, res);
        next();
    };
    return {
        name: 'audit-tool-proxy',
        configureServer(server) {
            server.middlewares.use(middleware);
        },
        configurePreviewServer(server) {
            server.middlewares.use(middleware);
        },
    };
}

export default {
    plugins: [auditProxy()],
};
