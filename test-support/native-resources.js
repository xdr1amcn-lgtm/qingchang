const path = require('node:path');

function nativeResource(...parts) {
  const resources = process.env.QINGCHANG_TEST_RESOURCES_DIR;
  return resources
    ? path.resolve(resources, ...parts)
    : path.join(__dirname, '..', 'vendor', ...parts);
}

module.exports = { nativeResource };
