"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IPC = void 0;
// IPC channel names — single source of truth
exports.IPC = {
    // Lock
    LOCK_START: 'lock:start',
    LOCK_RELEASE: 'lock:release',
    LOCK_STATUS: 'lock:status',
    // Trades
    TRADE_SAVE: 'trade:save',
    TRADE_GET_ACTIVE: 'trade:get-active',
    TRADE_GET_ALL: 'trade:get-all',
    TRADE_UPDATE: 'trade:update',
    // Journal
    JOURNAL_SAVE: 'journal:save',
    JOURNAL_GET_ALL: 'journal:get-all',
    // Settings
    SETTINGS_GET: 'settings:get',
    SETTINGS_SET: 'settings:set',
    // Process control
    PROCESS_KILL: 'process:kill',
    PROCESS_LAUNCH: 'process:launch',
    PROCESS_STATUS: 'process:status',
};
