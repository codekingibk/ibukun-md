'use strict'

// node-canvas needs a native toolchain on Windows; @napi-rs/canvas ships prebuilt
// binaries and exposes the same core drawing API. This shim keeps existing
// `require('canvas')` calls working without Visual Studio build tools.
const napi = require('@napi-rs/canvas')

function registerFont(file, options) {
    const family = typeof options === 'string' ? options : options && options.family
    try {
        return napi.GlobalFonts.registerFromPath(String(file), family || undefined)
    } catch {
        return false
    }
}

module.exports = Object.assign({}, napi, {
    registerFont,
    GlobalFonts: napi.GlobalFonts,
    Canvas: napi.Canvas,
    Image: napi.Image,
    ImageData: napi.ImageData
})
