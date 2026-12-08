import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { isProxyRequest, handleProxyRequest } = require('./proxy.cjs');
const { isSizesRequest, handleSizesRequest } = require('./sizes-api.cjs');

function auditProxy() {
    const middleware = (req, res, next) => {
        if (isProxyRequest(req)) return handleProxyRequest(req, res);
        if (isSizesRequest(req)) return handleSizesRequest(req, res);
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
