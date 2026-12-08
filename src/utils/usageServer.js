import http from 'http';
import { exec } from 'child_process';
import { getAllUsageData, getTimedUsage, purgeTimedUsage } from './usage.js';
import { getModelPricing, DEFAULT_MODEL_CONFIG } from '../data/model_config.js';
import { DATA_DIR } from './paths.js';
import { FLUXFLOW_LOGO_BASE64 } from './logoBase64.js';

let activeServer = null;
let activePort = null;

function generateDashboardHtml() {
    const logoDataUri = FLUXFLOW_LOGO_BASE64;
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>FluxFlow Token Usage & Analytics Dashboard</title>
    ${logoDataUri ? `<link rel="icon" type="image/png" href="${logoDataUri}">` : ''}
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    ${process.env.DASHBOARD_SYSTEM_FONT === 'true' ? '' : '<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">'}
    <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>
    <style>
        :root {
            --bg-base: #07090e;
            --bg-card: rgba(16, 22, 34, 0.75);
            --bg-card-hover: rgba(22, 30, 48, 0.85);
            --border-subtle: rgba(255, 255, 255, 0.08);
            --border-glow: rgba(56, 189, 248, 0.25);
            --text-main: #f1f5f9;
            --text-muted: #94a3b8;
            --text-dim: #64748b;
            --accent-cyan: #38bdf8;
            --accent-emerald: #10b981;
            --accent-violet: #a855f7;
            --accent-amber: #f59e0b;
            --accent-rose: #f43f5e;
            --accent-blue: #3b82f6;
            --radius-lg: 16px;
            --radius-md: 10px;
            --radius-sm: 6px;
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            background-color: var(--bg-base);
            color: var(--text-main);
            font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
            min-height: 100vh;
            overflow-x: hidden;
            user-select: none;
            -webkit-user-select: none;
            background-image:
                radial-gradient(circle at 15% 10%, rgba(56, 189, 248, 0.08) 0%, transparent 45%),
                radial-gradient(circle at 85% 20%, rgba(168, 85, 247, 0.08) 0%, transparent 45%),
                radial-gradient(circle at 50% 80%, rgba(16, 185, 129, 0.06) 0%, transparent 50%);
            background-attachment: fixed;
        }

        input {
            user-select: auto;
            -webkit-user-select: auto;
        }

        .mono {
            font-family: 'JetBrains Mono', monospace;
        }

        .glass-panel {
            background: var(--bg-card);
            backdrop-filter: blur(16px);
            -webkit-backdrop-filter: blur(16px);
            border: 1px solid var(--border-subtle);
            border-radius: var(--radius-lg);
            box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.37);
            transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .glass-panel:hover {
            border-color: rgba(255, 255, 255, 0.14);
        }

        header {
            position: sticky;
            top: 0;
            z-index: 100;
            backdrop-filter: blur(24px);
            background: rgba(7, 9, 14, 0.3);
            border-bottom: 1px solid var(--border-subtle);
            padding: 1rem 2rem;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .brand-container {
            display: flex;
            align-items: center;
            gap: 12px;
        }

        .brand-badge {
            width: 40px;
            height: 40px;
            border-radius: 10px;
            background: linear-gradient(135deg, #38bdf8 0%, #a855f7 100%);
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 800;
            font-size: 1.2rem;
            color: #fff;
            box-shadow: 0 0 20px rgba(56, 189, 248, 0.4);
        }

        .brand-title {
            font-size: clamp(1.1rem, 1.6vw, 1.4rem);
            font-weight: 700;
            letter-spacing: -0.02em;
            background: linear-gradient(to right, #ffffff, #94a3b8);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
        }

        .brand-subtitle {
            font-size: clamp(0.7rem, 0.9vw, 0.8rem);
            color: var(--text-dim);
            font-weight: 500;
        }

        .header-actions {
            display: flex;
            align-items: center;
            gap: 12px;
        }

        .status-pill {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 6px 14px;
            border-radius: 9999px;
            background: rgba(16, 185, 129, 0.1);
            border: 1px solid rgba(16, 185, 129, 0.25);
            color: #34d399;
            font-size: clamp(0.75rem, 0.9vw, 0.825rem);
            font-weight: 600;
        }

        .pulse-dot {
            width: 8px;
            height: 8px;
            background-color: #10b981;
            border-radius: 50%;
            box-shadow: 0 0 8px #10b981;
            animation: pulse-ring 2s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
        }

        @keyframes pulse-ring {
            0% { transform: scale(0.9); opacity: 0.8; }
            50% { transform: scale(1.3); opacity: 1; filter: drop-shadow(0 0 4px #10b981); }
            100% { transform: scale(0.9); opacity: 0.8; }
        }

        .btn {
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid var(--border-subtle);
            color: var(--text-main);
            padding: 8px 16px;
            border-radius: var(--radius-md);
            font-size: clamp(0.78rem, 0.9vw, 0.85rem);
            font-weight: 600;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            transition: all 0.2s ease;
        }

        .btn:hover {
            background: rgba(255, 255, 255, 0.1);
            border-color: rgba(255, 255, 255, 0.25);
            transform: translateY(-1px);
        }

        .btn-primary {
            background: linear-gradient(135deg, #0284c7 0%, #6366f1 100%);
            border: none;
            color: white;
            box-shadow: 0 4px 14px rgba(2, 132, 199, 0.3);
        }

        .btn-primary:hover {
            box-shadow: 0 6px 20px rgba(2, 132, 199, 0.5);
            background: linear-gradient(135deg, #0369a1 0%, #4f46e5 100%);
        }

        .container {
            max-width: 1480px;
            margin: 0 auto;
            padding: clamp(1rem, 2.5vw, 2.5rem);
            display: flex;
            flex-direction: column;
            gap: clamp(1.25rem, 2vw, 2rem);
        }

        .controls-bar {
            display: flex;
            flex-wrap: wrap;
            justify-content: space-between;
            align-items: center;
            gap: 1rem;
            padding: 1rem 1.5rem;
        }

        .tabs-group {
            display: flex;
            background: rgba(0, 0, 0, 0.3);
            border: 1px solid var(--border-subtle);
            border-radius: var(--radius-md);
            padding: 4px;
            gap: 4px;
        }

        .tab-btn {
            background: transparent;
            border: none;
            color: var(--text-muted);
            padding: 6px 16px;
            font-size: clamp(0.78rem, 0.9vw, 0.85rem);
            font-weight: 600;
            border-radius: var(--radius-sm);
            cursor: pointer;
            transition: all 0.2s ease;
        }

        .tab-btn.active {
            background: rgba(56, 189, 248, 0.15);
            color: var(--accent-cyan);
            border: 1px solid rgba(56, 189, 248, 0.3);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
        }

        .date-link {
            font-weight: 600;
            color: var(--accent-cyan);
            text-decoration: none;
            cursor: pointer;
            padding: 2px 4px;
            border-radius: var(--radius-sm);
            transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }

        .date-link:hover {
            transform: translateY(-1px);
            color: #fff;
        }

        .date-link.active {
            color: #f43f5e;
        }

        .date-link.active:hover {
            color: #fb7185;
        }

        .date-picker-group {
            display: flex;
            align-items: center;
            gap: 6px;
            background: rgba(0, 0, 0, 0.3);
            border: 1px solid var(--border-subtle);
            border-radius: var(--radius-md);
            padding: 3px 8px;
            transition: all 0.2s ease;
        }

        .date-picker-group:focus-within, .date-picker-group.active {
            border-color: rgba(56, 189, 248, 0.4);
            background: rgba(56, 189, 248, 0.08);
        }

        .date-input {
            background: transparent;
            border: none;
            color: var(--text-main);
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.78rem;
            outline: none;
            cursor: pointer;
            color-scheme: dark;
        }

        .date-input::-webkit-calendar-picker-indicator {
            filter: invert(0.8) sepia(100%) hue-rotate(170deg) brightness(1.2);
            cursor: pointer;
        }

        .metrics-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 1.25rem;
        }

        .metric-card {
            padding: clamp(1.15rem, 1.8vw, 1.6rem);
            position: relative;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }

        .metric-card::before {
            content: '';
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 3px;
            background: linear-gradient(90deg, transparent, var(--card-accent, var(--accent-cyan)), transparent);
            opacity: 0.8;
        }

        .metric-header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 0.75rem;
        }

        .metric-label {
            font-size: clamp(0.75rem, 0.9vw, 0.825rem);
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: var(--text-muted);
        }

        .metric-icon {
            width: 32px;
            height: 32px;
            border-radius: 8px;
            background: rgba(255, 255, 255, 0.04);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 1.1rem;
            color: var(--card-accent, var(--accent-cyan));
        }

        .metric-value {
            font-size: clamp(1.2rem, 1.65vw, 1.65rem);
            font-weight: 800;
            letter-spacing: -0.02em;
            color: var(--text-main);
            margin-bottom: 0.4rem;
            line-height: 1.2;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .metric-sub {
            font-size: clamp(0.725rem, 0.85vw, 0.8rem);
            color: var(--text-dim);
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .badge-positive {
            color: var(--accent-emerald);
            background: rgba(16, 185, 129, 0.1);
            padding: 2px 6px;
            border-radius: 4px;
            font-weight: 600;
        }

        .badge-info {
            color: var(--accent-cyan);
            background: rgba(56, 189, 248, 0.1);
            padding: 2px 6px;
            border-radius: 4px;
            font-weight: 600;
        }

        .chart-row {
            display: grid;
            grid-template-columns: 2fr 1fr;
            gap: 1.5rem;
        }

        @media (max-width: 1024px) {
            .chart-row {
                grid-template-columns: 1fr;
            }
        }

        .chart-box {
            padding: clamp(1.15rem, 1.8vw, 1.6rem);
            display: flex;
            flex-direction: column;
            gap: 1rem;
            min-height: 450px;
            max-height: 70vh;
            overflow: hidden;
        }

        .chart-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 0.5rem;
        }

        .chart-title-group {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        .chart-title {
            font-size: clamp(1rem, 1.3vw, 1.2rem);
            font-weight: 700;
            color: var(--text-main);
        }

        .chart-subtitle {
            font-size: clamp(0.75rem, 0.9vw, 0.85rem);
            color: var(--text-muted);
        }

        .chart-controls {
            display: flex;
            gap: 6px;
        }

        .chart-btn {
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid var(--border-subtle);
            color: var(--text-muted);
            padding: 4px 10px;
            border-radius: var(--radius-sm);
            font-size: 0.75rem;
            font-weight: 600;
            cursor: pointer;
        }

        .chart-btn.active {
            background: rgba(56, 189, 248, 0.2);
            color: var(--accent-cyan);
            border-color: rgba(56, 189, 248, 0.4);
        }

        .canvas-wrapper {
            position: relative;
            flex: 1;
            width: 100%;
            min-height: 280px;
            max-height: calc(70vh - 90px);
        }

        .pie-canvas-wrapper {
            position: relative;
            width: 100%;
            height: 210px;
            max-height: 220px;
            min-height: 180px;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }

        .secondary-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
            gap: 1.5rem;
        }

        .budget-box {
            padding: clamp(1.15rem, 1.8vw, 1.6rem);
            display: flex;
            flex-direction: column;
            gap: 1rem;
        }

        .budget-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
            gap: 1.25rem;
            margin-top: 0.25rem;
        }

        .budget-card {
            background: rgba(255, 255, 255, 0.02);
            border: 1px solid var(--border-subtle);
            border-radius: var(--radius-md);
            padding: 1.25rem;
            display: flex;
            flex-direction: column;
            gap: 0.9rem;
            transition: all 0.2s ease;
        }

        .budget-card:hover {
            border-color: rgba(255, 255, 255, 0.12);
            background: rgba(255, 255, 255, 0.035);
        }

        .budget-card-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding-bottom: 0.4rem;
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        }

        .budget-group-title {
            font-size: 0.95rem;
            font-weight: 700;
            color: var(--text-main);
            display: flex;
            align-items: center;
            gap: 7px;
        }

        .budget-sub-block {
            display: flex;
            flex-direction: column;
            gap: 0.45rem;
        }

        .budget-sub-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .budget-sub-title {
            font-size: 0.8rem;
            font-weight: 600;
            color: var(--text-muted);
            display: flex;
            align-items: center;
            gap: 5px;
        }

        .budget-sub-divider {
            height: 1px;
            background: rgba(255, 255, 255, 0.04);
            margin: 0.15rem 0;
        }

        .budget-title {
            font-size: 0.85rem;
            font-weight: 700;
            color: var(--text-main);
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .budget-tag {
            font-size: 0.7rem;
            padding: 2px 8px;
            border-radius: 999px;
            font-weight: 600;
            background: rgba(255, 255, 255, 0.05);
            color: var(--text-muted);
        }

        .budget-values {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
        }

        .budget-cur {
            font-size: clamp(1.2rem, 1.6vw, 1.5rem);
            font-weight: 800;
            color: var(--text-main);
        }

        .budget-max {
            font-size: 0.8rem;
            color: var(--text-dim);
            font-weight: 500;
        }

        .budget-progress-track {
            width: 100%;
            height: 8px;
            background: rgba(255, 255, 255, 0.05);
            border-radius: 999px;
            overflow: hidden;
            position: relative;
        }

        .budget-progress-fill {
            height: 100%;
            border-radius: 999px;
            transition: width 0.6s cubic-bezier(0.16, 1, 0.3, 1);
        }

        .budget-footer {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 0.75rem;
            color: var(--text-dim);
        }

        .table-box {
            padding: 1.5rem;
            overflow: hidden;
        }

        .table-wrapper {
            overflow-x: auto;
            margin-top: 1rem;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            text-align: left;
            font-size: clamp(0.78rem, 0.9vw, 0.85rem);
        }

        th {
            padding: 12px 16px;
            background: rgba(0, 0, 0, 0.2);
            color: var(--text-muted);
            font-weight: 600;
            border-bottom: 1px solid var(--border-subtle);
            text-transform: uppercase;
            font-size: clamp(0.68rem, 0.8vw, 0.75rem);
            letter-spacing: 0.05em;
        }

        th.sortable {
            cursor: pointer;
            user-select: none;
            transition: all 0.2s ease;
        }

        th.sortable:hover {
            color: var(--accent-cyan);
            background: rgba(56, 189, 248, 0.08);
        }

        th .sort-icon {
            display: inline-block;
            margin-left: 5px;
            height: 20px;
            width: 20px;
            font-size: 0.75rem;
            color: var(--text-dim);
            transition: transform 0.15s ease, color 0.15s ease;
        }

        th:first-child,
        td:first-child {
            width: auto;
            min-width: 140px;
        }

        .table-daily th:first-child,
        .table-daily td:first-child {
            min-width: 130px;
            width: 140px;
        }

        .table-models th:first-child,
        .table-models td:first-child {
            min-width: 220px;
        }

        .table-timed th:first-child,
        .table-timed td:first-child {
            min-width: 160px;
            width: 165px;
            white-space: nowrap;
        }

        .table-timed td,
        .table-daily td,
        .table-models td,
        .table-providers td {
            white-space: nowrap;
        }

        th.col-code,
        td.col-code {
            width: 170px;
            min-width: 170px;
            white-space: nowrap;
        }

        td {
            padding: 12px 16px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.04);
            color: var(--text-main);
        }

        tr:hover td {
            background: rgba(255, 255, 255, 0.02);
        }

        .table-pagination {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 0.85rem 0.25rem 0.25rem 0.25rem;
            border-top: 1px solid rgba(255, 255, 255, 0.05);
            margin-top: 0.75rem;
            flex-wrap: wrap;
            gap: 12px;
        }

        .pagination-info {
            font-size: 0.8rem;
            color: var(--text-muted);
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .pagination-controls {
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .page-btn {
            background: rgba(255, 255, 255, 0.04);
            border: 1px solid var(--border-subtle);
            color: var(--text-main);
            padding: 4px 10px;
            border-radius: var(--radius-sm);
            font-size: 0.78rem;
            cursor: pointer;
            transition: all 0.2s ease;
            font-family: inherit;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 30px;
        }

        .page-btn:hover:not(:disabled) {
            background: rgba(56, 189, 248, 0.12);
            border-color: var(--accent-cyan);
            color: var(--accent-cyan);
        }

        .page-btn:disabled {
            opacity: 0.35;
            cursor: not-allowed;
        }

        .page-btn.active {
            background: var(--accent-cyan);
            color: #0b0f17;
            font-weight: 700;
            border-color: var(--accent-cyan);
        }

        .breakdown-list {
            display: flex;
            flex-direction: column;
            gap: 10px;
            margin-top: 8px;
            overflow-y: auto;
            max-height: 160px;
            padding-right: 4px;
        }

        .breakdown-item {
            display: flex;
            flex-direction: column;
            gap: 6px;
        }

        .breakdown-header {
            display: flex;
            justify-content: space-between;
            font-size: 0.825rem;
        }

        .progress-bar-bg {
            width: 100%;
            height: 6px;
            background: rgba(255, 255, 255, 0.06);
            border-radius: 999px;
            overflow: hidden;
        }

        .progress-bar-fill {
            height: 100%;
            border-radius: 999px;
            background: linear-gradient(90deg, var(--accent-cyan), var(--accent-violet));
            transition: width 0.6s cubic-bezier(0.4, 0, 0.2, 1);
        }

        footer {
            margin-top: 3rem;
            padding: 1.5rem 2rem;
            border-top: 1px solid var(--border-subtle);
            text-align: center;
            color: var(--text-dim);
            font-size: 0.8rem;
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 1rem;
        }
    </style>
</head>
<body>
    <header>
        <div class="brand-container">
            <div class="brand-badge">
                ${logoDataUri ? `<img src="${logoDataUri}" alt="FluxFlow" style="width: 100%; height: 100%; object-fit: cover; border-radius: 10px;" />` : '⚡'}
            </div>
            <div>
                <div class="brand-title">FluxFlow Analytics</div>
                <div class="brand-subtitle">Token Intelligence & Activity Monitor</div>
            </div>
        </div>
        <div class="header-actions">
            <button class="btn" id="btn-export-csv" title="Export Selected Token Usage as CSV">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                Export CSV
            </button>
            <button class="btn btn-primary" id="btn-refresh">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                Sync Now
            </button>
        </div>
    </header>

    <div class="container">
        <!-- Controls Bar -->
        <div class="glass-panel controls-bar">
            <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                <span style="font-size: 0.85rem; font-weight: 700; color: var(--text-muted);">TIME RANGE:</span>
                <div class="tabs-group" id="range-tabs">
                    <button class="tab-btn" data-range="today">Today</button>
                    <button class="tab-btn active" data-range="7d">Last 7 Days</button>
                    <button class="tab-btn" data-range="14d">Last 14 Days</button>
                    <button class="tab-btn" data-range="30d">Last 30 Days</button>
                    <button class="tab-btn" data-range="custom">Custom</button>
                </div>
                <div class="date-picker-group" id="custom-date-container" style="display: none;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" stroke-width="2" style="flex-shrink:0;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                    <input type="date" id="date-from" class="date-input" title="From Date">
                    <span style="color: var(--text-dim); font-size: 0.75rem;">→</span>
                    <input type="date" id="date-to" class="date-input" title="To Date">
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 12px;">
                <label style="font-size: 0.8rem; color: var(--text-dim); display: flex; align-items: center; gap: 6px; cursor: pointer;">
                    <input type="checkbox" id="auto-refresh-check" style="accent-color: var(--accent-cyan);">
                    Auto-Sync (30s)
                </label>
                <span style="font-size: 0.75rem; color: var(--text-dim);" id="last-sync-time">Last synced: just now</span>
            </div>
        </div>

        <!-- Metrics Cards -->
        <div class="metrics-grid">
            <div class="glass-panel metric-card" style="--card-accent: var(--accent-cyan);">
                <div class="metric-header">
                    <span class="metric-label">Total Tokens</span>
                    <div class="metric-icon">✦</div>
                </div>
                <div class="metric-value mono" id="m-total-tokens">0</div>
                <div class="metric-sub">
                    <span class="badge-info" id="m-tokens-detail">0 In / 0 Out</span>
                </div>
            </div>

            <div class="glass-panel metric-card" style="--card-accent: var(--accent-emerald);">
                <div class="metric-header">
                    <span class="metric-label">Cache Ratio</span>
                    <div class="metric-icon">⚡</div>
                </div>
                <div class="metric-value mono" id="m-cached-tokens">0%</div>
                <div class="metric-sub">
                    <span class="badge-positive" id="m-cached-saved">0 cached tokens</span>
                </div>
            </div>

            <div class="glass-panel metric-card" style="--card-accent: var(--accent-amber);">
                <div class="metric-header">
                    <span class="metric-label">API Requests</span>
                    <div class="metric-icon">⚙️</div>
                </div>
                <div class="metric-value mono" id="m-total-requests">0</div>
                <div class="metric-sub">
                    <span id="m-requests-sub">Success Only</span>
                </div>
            </div>

            <div class="glass-panel metric-card" style="--card-accent: var(--accent-rose);">
                <div class="metric-header">
                    <span class="metric-label">Tool Reliability</span>
                    <div class="metric-icon">🛠️</div>
                </div>
                <div class="metric-value mono" id="m-tool-rate">100%</div>
                <div class="metric-sub">
                    <span id="m-tool-sub">0 ok / 0 err / 0 denied</span>
                </div>
            </div>

            <div class="glass-panel metric-card" style="--card-accent: var(--accent-blue);">
                <div class="metric-header">
                    <span class="metric-label">Code Impact</span>
                    <div class="metric-icon">📝</div>
                </div>
                <div class="metric-value mono" id="m-code-delta">+0 / -0</div>
                <div class="metric-sub">
                    <span id="m-code-net">Net: 0 lines</span>
                </div>
            </div>

            <div class="glass-panel metric-card" style="--card-accent: #f59e0b;">
                <div class="metric-header">
                    <span class="metric-label">Estimated Cost</span>
                    <div class="metric-icon">💎</div>
                </div>
                <div class="metric-value mono" id="m-total-cost" style="color: #fbbf24;">$0.00</div>
                <div class="metric-sub">
                    <span id="m-cost-sub" class="badge-info" style="font-size: 0.75rem;">Based on pricing</span>
                </div>
            </div>
        </div>

        <!-- Budget & Quota Tracking -->
        <div class="glass-panel budget-box" id="budget-section">
            <div class="chart-header">
                <div class="chart-title-group">
                    <div class="chart-title" style="display: flex; align-items: center; gap: 8px;">
                        <span>💰</span>
                        <span>Budget & Quota Tracking</span>
                        <span id="budget-tier-pill" style="display: none; font-size: 0.7rem; margin-left: 4px;"></span>
                    </div>
                    <div class="chart-subtitle" id="budget-subtitle">Real-time spend against configured daily and monthly token limits</div>
                </div>
                <div id="budget-reset-badge" style="font-size: 0.75rem; color: var(--text-muted); background: rgba(0,0,0,0.3); padding: 4px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle);">
                    Reset Mode: Daily
                </div>
            </div>
            <div class="budget-grid" id="budget-grid-cards">
                <!-- Dynamically populated by JS -->
            </div>
        </div>

        <!-- Main Chart Row -->
        <div class="chart-row">
            <!-- Timeline Chart -->
            <div class="glass-panel chart-box">
                <div class="chart-header">
                    <div class="chart-title-group">
                        <div class="chart-title">Token Consumption Trends</div>
                        <div class="chart-subtitle">INPUT, OUTPUT, and Cached tokens breakdown</div>
                    </div>
                    <div class="chart-controls">
                        <button class="chart-btn active" data-chart-type="bar">Stacked Bar</button>
                        <button class="chart-btn" data-chart-type="line">Area Chart</button>
                    </div>
                </div>
                <div class="canvas-wrapper">
                    <canvas id="timelineChart"></canvas>
                </div>
            </div>

            <!-- Provider / Model Share -->
            <div class="glass-panel chart-box">
                <div class="chart-header">
                    <div class="chart-title-group">
                        <div class="chart-title">Token Share by Provider</div>
                        <div class="chart-subtitle">Distribution of tokens across Inference Providers</div>
                    </div>
                </div>
                <div class="pie-canvas-wrapper">
                    <canvas id="providerPieChart"></canvas>
                </div>
                <div class="breakdown-list" id="provider-breakdown-list"></div>
            </div>
        </div>

        <!-- Secondary Charts -->
        <div class="secondary-grid">
            <!-- Tool Execution Health -->
            <div class="glass-panel chart-box">
                <div class="chart-header">
                    <div class="chart-title-group">
                        <div class="chart-title">Tool Executions & Reliability</div>
                        <div class="chart-subtitle">Success, Error & Permission Denial breakdown</div>
                    </div>
                </div>
                <div class="canvas-wrapper">
                    <canvas id="toolChart"></canvas>
                </div>
            </div>

            <!-- Code Velocity -->
            <div class="glass-panel chart-box">
                <div class="chart-header">
                    <div class="chart-title-group">
                        <div class="chart-title">Code Modification Volume</div>
                        <div class="chart-subtitle">Lines of code written (+) vs deleted (-) by agents</div>
                    </div>
                </div>
                <div class="canvas-wrapper">
                    <canvas id="codeChart"></canvas>
                </div>
            </div>
        </div>

        <!-- Detailed Breakdown Table -->
        <div class="glass-panel table-box">
            <div class="chart-header">
                <div class="chart-title-group">
                    <div class="chart-title" id="table-view-title">Daily Detailed Token Records</div>
                    <div class="chart-subtitle" id="table-view-subtitle">Itemized log of daily token counts, cache ratios, and tool operations</div>
                </div>
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <div class="tabs-group" id="table-mode-tabs">
                        <button class="tab-btn active" data-table-mode="daily">Daily Records</button>
                        <button class="tab-btn" data-table-mode="models">Model Stats</button>
                        <button class="tab-btn" data-table-mode="providers">Provider Stats</button>
                        <button class="tab-btn" data-table-mode="timed">Timed (Per-Call)</button>
                    </div>
                    <input type="text" id="table-search" placeholder="Search..." style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-subtle); height: 37px; color: var(--text-main); padding: 6px 12px; border-radius: var(--radius-sm); font-size: 0.8rem; outline: none;">
                    <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 0.8rem; color: var(--text-muted); cursor: pointer; user-select: none;">
                        <input type="checkbox" id="show-ttft-check" style="cursor: pointer; accent-color: var(--accent-cyan);">
                        Show TTFT
                    </label>
                </div>
            </div>
            <div class="table-wrapper">
                <table id="usage-table">
                    <thead id="usage-table-head">
                        <!-- Populated by JS -->
                    </thead>
                    <tbody id="usage-table-body">
                        <!-- Populated by JS -->
                    </tbody>
                </table>
            </div>
            <div class="table-pagination" id="table-pagination-container" style="display: none;">
                <div class="pagination-info" id="pagination-info"></div>
                <div class="pagination-controls" id="pagination-controls"></div>
            </div>
        </div>
    </div>

    <footer>
        <div>FluxFlow CLI • High-Fidelity Agentic Terminal</div>
        <div>Data stored locally in ${DATA_DIR.replaceAll('\\\\', '/').replaceAll('\\', '/')}</div>
    </footer>

    <script>
        let rawData = null;
        let activeRange = '7d';
        let chartType = 'bar';
        let tableMode = 'daily';
        let dailySortField = 'date';
        let dailySortOrder = 'desc';
        let modelSortField = 'tokens';
        let modelSortOrder = 'desc';
        let timedSortField = 'time';
        let timedSortOrder = 'desc';
        let providerSortField = 'tokens';
        let providerSortOrder = 'desc';
        let timedCurrentPage = 1;
        const timedPageSize = 50;
        let timelineChart = null;
        let providerPieChart = null;
        let toolChart = null;
        let codeChart = null;

        let customStartDate = null;
        let customEndDate = null;

        function getModelBaseName(modelStr) {
                    if (!modelStr || typeof modelStr !== 'string') return modelStr || '';
                    let m = modelStr;
                    // Strip @ prefix: randomcryptononsense@model-id -> model-id
                    const atIdx = m.lastIndexOf('@');
                    if (atIdx !== -1) m = m.slice(atIdx + 1);
                    // Basename: last slash or backslash wins
                    const slashIdx = Math.max(m.lastIndexOf('/'), m.lastIndexOf(String.fromCharCode(92)));
if (slashIdx !== -1) m = m.slice(slashIdx + 1);
// Sneaky suffix guard: model123/free must show model123, not free
if (m.toLowerCase() === 'free' && slashIdx !== -1) {
    const pre = modelStr.slice(0, slashIdx);
    const preSlash = Math.max(pre.lastIndexOf('/'), pre.lastIndexOf(String.fromCharCode(92)));
    m = preSlash !== -1 ? pre.slice(preSlash + 1) : pre;
}
return m || modelStr;
        }

        function formatNumber(num) {
            if (num === undefined || num === null) return '0';
            if (num >= 1_000_000) return (num / 1_000_000).toFixed(2) + 'M';
            if (num >= 1_000) return (num / 1_000).toFixed(1) + 'k';
            return num.toLocaleString();
        }

        function formatCost(val) {
            const num = Number(val) || 0;
            if (num <= 0) return '-';
            if (num < 0.001) return '<$0.001';
            return '$' + num.toFixed(num < 0.01 ? 4 : 3);
        }

        function buildCostTitle(breakdown, totalCost) {
            if (!breakdown) {
                const num = Number(totalCost) || 0;
                return num > 0 ? 'Total: $' + num.toFixed(6) : '';
            }
            const parts = [];
            if (breakdown.inputCost > 0) parts.push('Input: $' + breakdown.inputCost.toFixed(6));
            if (breakdown.cacheReadCost > 0) parts.push('Cache Read: $' + breakdown.cacheReadCost.toFixed(6));
            if (breakdown.cacheWriteCost > 0) parts.push('Cache Write: $' + breakdown.cacheWriteCost.toFixed(6));
            if (breakdown.outputCost > 0) parts.push('Output: $' + breakdown.outputCost.toFixed(6));
            const total = Number(totalCost) || 0;
            if (total > 0) parts.push('Total: $' + total.toFixed(6));
            return parts.join('\\n');
        }

        function filterTimelineByRange(timeline, range) {
            if (!timeline || timeline.length === 0) return [];
            const todayStr = rawData.currentDate || new Date().toISOString().split('T')[0];
            const todayTime = new Date(todayStr).getTime();

            if (range === 'custom') {
                const startStr = customStartDate || document.getElementById('date-from')?.value;
                const endStr = customEndDate || document.getElementById('date-to')?.value || todayStr;
                const min30Limit = todayTime - 29 * 24 * 60 * 60 * 1000;
                const startTime = startStr ? Math.max(new Date(startStr).getTime(), min30Limit) : min30Limit;
                const endTime = endStr ? new Date(endStr).getTime() : todayTime;

                return timeline.filter(item => {
                    const itemTime = new Date(item.date).getTime();
                    return itemTime >= startTime && itemTime <= endTime;
                });
            }

            let days = 7;
            if (range === 'today') days = 1;
            else if (range === '7d') days = 7;
            else if (range === '14d') days = 14;
            else if (range === '30d') days = 30;
            else days = 30;

            const cutoff = todayTime - (days - 1) * 24 * 60 * 60 * 1000;
            return timeline.filter(item => {
                const itemTime = new Date(item.date).getTime();
                return itemTime >= cutoff;
            });
        }

        let lastSyncTs = null;
        function updateLastSyncLabel() {
            const el = document.getElementById('last-sync-time');
            if (!el) return;
            if (!lastSyncTs) { el.textContent = 'Last synced: just now'; return; }
            const secs = Math.floor((Date.now() - lastSyncTs) / 1000);
            let rel;
            if (secs < 5) rel = 'just now';
            else if (secs < 60) rel = secs + 's ago';
            else if (secs < 3600) rel = Math.floor(secs / 60) + 'm ago';
            else if (secs < 86400) rel = Math.floor(secs / 3600) + 'h ago';
            else rel = Math.floor(secs / 86400) + 'd ago';
            el.textContent = 'Last synced: ' + rel;
        }
        setInterval(updateLastSyncLabel, 1000);

        async function fetchData() {
            try {
                const res = await fetch('/api/usage');
                rawData = await res.json();
                renderDashboard();
                lastSyncTs = Date.now();
                updateLastSyncLabel();
            } catch (err) {
                console.error('Failed to sync usage data:', err);
            }
        }

        function renderDashboard() {
            if (!rawData || !rawData.timeline) return;

            const filtered = filterTimelineByRange(rawData.timeline, activeRange);

            let totalTokens = 0;
            let cachedTokens = 0;
            let candidateTokens = 0;
            let promptTokens = 0;
            let agentRequests = 0;
            let bgRequests = 0;
            let searchRequests = 0;
            let toolSuccess = 0;
            let toolFailure = 0;
            let toolDenied = 0;
            let linesAdded = 0;
            let linesRemoved = 0;
            let totalCost = 0;

            const providerTokens = {};
            const modelTokens = {};

            filtered.forEach(item => {
                totalTokens += item.tokens || 0;
                cachedTokens += item.cachedTokens || 0;
                candidateTokens += item.candidateTokens || 0;
                promptTokens += item.promptTokens || 0;
                agentRequests += item.agent || 0;
                bgRequests += item.background || 0;
                searchRequests += item.search || 0;
                toolSuccess += item.toolSuccess || 0;
                toolFailure += item.toolFailure || 0;
                toolDenied += item.toolDenied || 0;
                linesAdded += item.linesAdded || 0;
                linesRemoved += item.linesRemoved || 0;
                totalCost += item.cost || 0;

                const models = item.models || {};
                for (const prov in models) {
                    providerTokens[prov] = (providerTokens[prov] || 0);
                    for (const m in models[prov]) {
                        const mTok = models[prov][m]?.tokens || 0;
                        providerTokens[prov] += mTok;
                        modelTokens[m] = (modelTokens[m] || 0) + mTok;
                    }
                }
            });

            document.getElementById('m-total-tokens').textContent = formatNumber(totalTokens);
            document.getElementById('m-tokens-detail').textContent = \`\${formatNumber(promptTokens)} In / \${formatNumber(candidateTokens)} Out\`;

            const cachePercent = promptTokens > 0 ? ((cachedTokens / promptTokens) * 100).toFixed(1) : 0;
            document.getElementById('m-cached-tokens').textContent = cachePercent + '%';
            document.getElementById('m-cached-saved').textContent = \`\${formatNumber(cachedTokens)} / \${formatNumber(promptTokens)} Cached\`;

            const totalReq = agentRequests + bgRequests + searchRequests;
            document.getElementById('m-total-requests').textContent = totalReq.toLocaleString();

            const totalTools = toolSuccess + toolFailure + toolDenied;
            const toolRate = totalTools > 0 ? ((toolSuccess / totalTools) * 100).toFixed(1) : 100;
            document.getElementById('m-tool-rate').textContent = toolRate + '%';
            document.getElementById('m-tool-sub').textContent = \`\${toolSuccess} ok / \${toolFailure} err / \${toolDenied} denied\`;

            document.getElementById('m-code-delta').innerHTML = \`<span style="color: #38bdf8;">+\${formatNumber(linesAdded)}</span> <span style="color: #64748b; font-size: 0.85em;">/</span> <span style="color: #f43f5e;">-\${formatNumber(linesRemoved)}</span>\`;
            document.getElementById('m-code-net').textContent = \`Net: \${linesAdded - linesRemoved >= 0 ? '+' : ''}\${formatNumber(linesAdded - linesRemoved)} lines\`;

            const costEl = document.getElementById('m-total-cost');
            if (costEl) costEl.textContent = formatCost(totalCost);
            const costSub = document.getElementById('m-cost-sub');
            if (costSub) costSub.textContent = totalCost > 0 ? \`Active range spend\` : 'No cost data';

            if (rawData && rawData.budget) {
                renderBudget(rawData.budget);
            }

            renderTimelineChart(filtered);
            renderProviderChart(providerTokens, totalTokens);
            renderToolChart(filtered);
            renderCodeChart(filtered);
            renderTable(filtered);
        }

        function getProviderBrandIcon(providerName, size = 20) {
            const p = (providerName || '').toLowerCase().trim();
            if (p.includes('numes')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <rect width="24" height="24" rx="6" fill="#0F172A"/>
                    <path d="M6 17V7h2.2l5.2 6.6V7H16v10h-2.2L8.6 10.4V17H6z" fill="#38BDF8"/>
                </svg>\`;
            } else if (p.includes('coarena')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2.5" fill="none" stroke-dasharray="50 15" stroke-linecap="round"/>
                    <rect x="10" y="7" width="2.5" height="3.5" rx="1" fill="currentColor"/>
                    <rect x="10" y="13.5" width="2.5" height="3.5" rx="1" fill="currentColor"/>
                </svg>\`;
            } else if (p.includes('xkiro') || p.includes('kiro')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <rect width="24" height="24" rx="7" fill="#16A34A"/>
                    <path d="M7 6.5C9.5 8 10.5 9 12 11.2C13.5 9 14.5 8 17 6.5C15 8.5 13.8 9.8 12 12.6C10.2 9.8 9 8.5 7 6.5Z" fill="#FFFFFF"/>
                    <path d="M7 17.5C9.5 16 10.5 15 12 12.8C13.5 15 14.5 16 17 17.5C15 15.5 13.8 14.2 12 11.4C10.2 14.2 9 15.5 7 17.5Z" fill="#FFFFFF"/>
                    <path d="M6.5 7C8 9.5 9 10.5 11.2 12C9 13.5 8 14.5 6.5 17C8.5 15 9.8 13.8 12.6 12C9.8 10.2 8.5 9 6.5 7Z" fill="#FFFFFF"/>
                    <path d="M17.5 7C16 9.5 15 10.5 12.8 12C15 13.5 16 14.5 17.5 17C15.5 15 14.2 13.8 11.4 12C14.2 10.2 15.5 9 17.5 7Z" fill="#FFFFFF"/>
                </svg>\`;
            } else if (p.includes('google') || p.includes('gemini')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                        <linearGradient id="gg-gemini" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stop-color="#4285F4"/>
                            <stop offset="45%" stop-color="#9B72CB"/>
                            <stop offset="100%" stop-color="#EA4335"/>
                        </linearGradient>
                    </defs>
                    <path d="M12 1C12 7.075 7.075 12 1 12C7.075 12 12 16.925 12 23C12 16.925 16.925 12 23 12C16.925 12 12 7.075 12 1Z" fill="url(#gg-gemini)"/>
                </svg>\`;
            } else if (p.includes('nvidia')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M9.85 7.15c.61-.17 1.43-.27 2.15-.27 3.32 0 6.01 2.37 6.01 5.3s-2.69 5.3-6.01 5.3c-.72 0-1.54-.1-2.15-.27V7.15zM2.5 12.18c0-3.32 2.3-6.17 5.75-6.9v13.8c-3.45-.73-5.75-3.58-5.75-6.9zm13.1 4.74c1.88-1.07 3.15-2.88 3.15-4.74 0-1.86-1.27-3.67-3.15-4.74l1.58-1.58C19.98 7.37 21.5 9.61 21.5 12.18s-1.52 4.81-4.32 6.32l-1.58-1.58z" fill="#76B900"/>
                </svg>\`;
            } else if (p.includes('deepseek')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M12 2C6.48 2 2 6.48 2 12c0 3.82 2.15 7.14 5.3 8.84.18-.7.42-1.65.42-2.3 0-.82-.24-1.22-.52-1.74-.75-1.39-1.2-2.63-1.2-4.4 0-3.1 2.33-5.6 5.21-5.6 2.88 0 5.21 2.5 5.21 5.6 0 2.22-.73 4.14-2.11 5.42-.51.48-.96 1.05-.96 1.83 0 .7.26 1.58.42 2.24C17.65 20.25 22 16.63 22 12c0-5.52-4.48-10-10-10z" fill="#1D4ED8"/>
                    <circle cx="10" cy="11.5" r="1.4" fill="#60A5FA"/>
                    <circle cx="14" cy="11.5" r="1.4" fill="#60A5FA"/>
                </svg>\`;
            } else if (p.includes('mistral')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <rect x="2" y="3" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="18.4" y="3" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="2" y="8.4" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="7.4" y="8.4" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="13" y="8.4" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="18.4" y="8.4" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="2" y="13.8" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="7.4" y="13.8" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="13" y="13.8" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="18.4" y="13.8" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="2" y="19.2" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                    <rect x="18.4" y="19.2" width="3.6" height="3.6" rx="0.5" fill="#FF7000"/>
                </svg>\`;
            } else if (p.includes('openrouter')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <rect x="3" y="3" width="7" height="7" rx="2" fill="#6366F1"/>
                    <rect x="14" y="3" width="7" height="7" rx="2" fill="#38BDF8"/>
                    <rect x="3" y="14" width="7" height="7" rx="2" fill="#38BDF8"/>
                    <rect x="14" y="14" width="7" height="7" rx="2" fill="#6366F1"/>
                    <path d="M10 6.5h4M6.5 10v4M17.5 10v4M10 17.5h4" stroke="rgba(255,255,255,0.85)" stroke-width="1.6" stroke-linecap="round"/>
                </svg>\`;
            } else if (p.includes('ollama')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M8 3h3v4.5h2V4h3v8.5c0 2.2-1.8 4-4 4h-1v4.5H9V16.5H8c-2.2 0-4-1.8-4-4V7c0-2.2 1.8-4 4-4z" fill="#F59E0B"/>
                    <circle cx="10" cy="5.8" r="1.1" fill="#1E293B"/>
                    <circle cx="14" cy="5.8" r="1.1" fill="#1E293B"/>
                </svg>\`;
            } else if (p.includes('inferx')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                        <linearGradient id="inf-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stop-color="#EC4899"/>
                            <stop offset="100%" stop-color="#8B5CF6"/>
                        </linearGradient>
                    </defs>
                    <path d="M4 4l6.5 7L4 20h3.5l4.5-5.2 4.5 5.2H20l-6.5-9L20 4h-3.5L12 9.2 7.5 4H4z" fill="url(#inf-grad)"/>
                </svg>\`;
            } else if (p.includes('sensenova') || p.includes('sense')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                        <linearGradient id="sense-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stop-color="#06B6D4"/>
                            <stop offset="100%" stop-color="#6366F1"/>
                        </linearGradient>
                    </defs>
                    <circle cx="12" cy="12" r="8.5" stroke="url(#sense-grad)" stroke-width="2"/>
                    <path d="M12 5v14M5 12h14M7 7l10 10M17 7L7 17" stroke="url(#sense-grad)" stroke-width="1.5" stroke-linecap="round"/>
                </svg>\`;
            } else if (p.includes('poolside') || p.includes('pool')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M2 12C2 12 5 9 12 9C19 9 22 12 22 12C22 12 19 15 12 15C5 15 2 12 2 12Z" stroke="#38BDF8" stroke-width="2" stroke-linejoin="round"/>
                    <circle cx="12" cy="12" r="2.5" fill="#38BDF8"/>
                    <path d="M4 17C6 19 9 20 12 20C15 20 18 19 20 17" stroke="#38BDF8" stroke-width="1.5" stroke-linecap="round"/>
                </svg>\`;
            } else if (p.includes('9router') || p.includes('router')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="12" cy="12" r="9" stroke="#EC4899" stroke-width="2"/>
                    <path d="M12 7v5l3 3" stroke="#EC4899" stroke-width="2" stroke-linecap="round"/>
                    <circle cx="12" cy="12" r="2" fill="#EC4899"/>
                </svg>\`;
            } else if (p.includes('aihubmix') || p.includes('hubmix')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="12" cy="4.5" r="2.8" fill="#A855F7"/>
                    <circle cx="5" cy="18" r="2.8" fill="#D946EF"/>
                    <circle cx="19" cy="18" r="2.8" fill="#EC4899"/>
                    <path d="M12 7.5v6.5M12 14L6.8 16.8M12 14l5.2 2.8" stroke="#A855F7" stroke-width="1.8" stroke-linecap="round"/>
                </svg>\`;
            } else if (p.includes('anthropic') || p.includes('claude')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M14.5 3L8 21h3.5l1.3-3.8h4.4L18.5 21H22L15.5 3h-1zm.3 4.2l1.6 6.8h-3.2l1.6-6.8zM2 21h3.5L9.5 3H6L2 21z" fill="#D97757"/>
                </svg>\`;
            } else if (p.includes('infron')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M3 8.5L21 11.5L21 12.8L3 9.8Z" fill="#38BDF8"/>
                    <path d="M3 11.2L21 14.2L21 15.8L3 12.8Z" fill="#38BDF8"/>
                    <path d="M3 14.2L21 17.2L16 20.5L6 20.5L3 16.5Z" fill="#38BDF8"/>
                </svg>\`;
            } else if (p.includes('tokenharbor') || p.includes('token') || p.includes('harbor')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M12 2.5L16 6.5H13.5V14.5H10.5V6.5H8L12 2.5Z" fill="#38BDF8"/>
                    <path d="M5 8.5V14C5 17.866 8.134 21 12 21C15.866 21 19 17.866 19 14V8.5" stroke="#38BDF8" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M12 14.5V18.5" stroke="#38BDF8" stroke-width="2.3" stroke-linecap="round"/>
                </svg>\`;
            } else if (p.includes('explabs') || p.includes('experiential')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M6 3.5C10.5 3.5 12 8 12 12C12 16 10.5 20.5 6 20.5" stroke="#A855F7" stroke-width="2" stroke-linecap="round"/>
                    <path d="M18 3.5C13.5 3.5 12 8 12 12C12 16 13.5 20.5 18 20.5" stroke="#A855F7" stroke-width="2" stroke-linecap="round"/>
                    <path d="M12 12C12.5 8.5 16 6 18.5 6.5C19 9 16.5 12.5 12 12Z" fill="#A855F7" stroke="#A855F7" stroke-width="0.8" stroke-linejoin="round"/>
                </svg>\`;
            } else if (p.includes('apinex')) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <rect x="2" y="2" width="20" height="20" rx="6" fill="#18191C"/>
                    <path d="M7 6.5L10.5 11.2L9.2 13L6 17.5H8.2L10.4 14.3L11.5 15.8L10.8 17.5H13L11.8 14.8L14.2 11.5L13 9.8L10.2 6.5H7Z" fill="#EAB308"/>
                    <path d="M17 6.5L12.2 13.2L13.5 15L17.8 17.5H15.4L12.3 14.1L13.8 11.8L14.8 10L14.2 6.5H17Z" fill="#EAB308"/>
                </svg>\`;
            } else if (p.includes('openai') || p.includes('custom') || (p.startsWith('http') && p.endsWith('v1'))) {
                return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" style="vertical-align: middle; flex-shrink: 0;" xmlns="http://www.w3.org/2000/svg">
                    <path d="M20.5 10.3a5.5 5.5 0 0 0-.4-4.5 5.6 5.6 0 0 0-5.8-2.6A5.5 5.5 0 0 0 9.8 1.8a5.6 5.6 0 0 0-5.3 3.9 5.5 5.5 0 0 0-3.3 3.6 5.6 5.6 0 0 0 .9 6.2 5.5 5.5 0 0 0 .4 4.5 5.6 5.6 0 0 0 5.8 2.6 5.5 5.5 0 0 0 4.5 1.4 5.6 5.6 0 0 0 5.3-3.9 5.5 5.5 0 0 0 3.3-3.6 5.6 5.6 0 0 0-.9-6.2z" stroke="#10A37F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>\`;
            }
            return \`<span style="color: var(--accent-cyan); font-size: 1.1rem; vertical-align: middle;">✦</span>\`;
        }

        function formatProviderName(providerName) {
            if (!providerName) return 'Unknown';
            return providerName;
        }

        function renderBudget(budgetData) {
            const section = document.getElementById('budget-section');
            const grid = document.getElementById('budget-grid-cards');
            const tierPill = document.getElementById('budget-tier-pill');
            const resetBadge = document.getElementById('budget-reset-badge');
            const subtitleEl = document.getElementById('budget-subtitle');

            if (!budgetData) {
                if (section) section.style.display = 'none';
                return;
            }

            const isProviderMode = budgetData.providerBudgetsList && budgetData.providerBudgetsList.length > 0;

            if (isProviderMode) {
                // Filter only providers that have at least one active limit (not unlimited)
                const activeProviders = budgetData.providerBudgetsList.filter(p => !p.isDailyUnlimited || !p.isMonthlyUnlimited);
                if (activeProviders.length === 0) {
                    if (section) section.style.display = 'none';
                    return;
                }
                if (section) section.style.display = 'block';

                tierPill.style.display = 'inline-block';
                tierPill.className = 'badge-positive';
                tierPill.textContent = \`Provider Mode (\${activeProviders.length} Active)\`;
                subtitleEl.textContent = 'Enforcing provider-specific daily, monthly, and turn quotas';
                resetBadge.textContent = 'Reset: ' + (budgetData.resetMode || 'None') + (budgetData.resetMode === 'Custom' ? \` (Day \${budgetData.resetDay})\` : '');

                let cardsHtml = '';
                activeProviders.forEach(prov => {
                    const dailyTokens = prov.dailyTokens || 0;
                    const dailyLimit = prov.dailyTokenLimit || 0;
                    const isDailyUnlimited = prov.isDailyUnlimited;
                    const dailyPct = (!isDailyUnlimited && dailyLimit > 0) ? Math.min(100, (dailyTokens / dailyLimit) * 100) : 0;
                    const dailyColor = dailyPct >= 90 ? 'linear-gradient(90deg, #f43f5e, #e11d48)' : dailyPct >= 75 ? 'linear-gradient(90deg, #f59e0b, #d97706)' : 'linear-gradient(90deg, #38bdf8, #0284c7)';

                    const monthlyTokens = prov.monthlyTokens || 0;
                    const monthlyLimit = prov.monthlyTokenLimit || 0;
                    const isMonthlyUnlimited = prov.isMonthlyUnlimited;
                    const monthlyPct = (!isMonthlyUnlimited && monthlyLimit > 0) ? Math.min(100, (monthlyTokens / monthlyLimit) * 100) : 0;
                    const monthlyColor = monthlyPct >= 90 ? 'linear-gradient(90deg, #f43f5e, #e11d48)' : monthlyPct >= 75 ? 'linear-gradient(90deg, #f59e0b, #d97706)' : 'linear-gradient(90deg, #a855f7, #7c3aed)';

                    const dailyBlock = isDailyUnlimited ? '' : \`
                        <!-- Daily Budget Sub-Block -->
                        <div class="budget-sub-block">
                            <div class="budget-sub-header">
                                <span class="budget-sub-title">⚡ Daily Token Budget</span>
                                <span class="budget-tag" style="font-size: 0.68rem; padding: 1px 6px;">\${dailyPct.toFixed(1)}%</span>
                            </div>
                            <div class="budget-values">
                                <div class="budget-cur mono">\${formatNumber(dailyTokens)}</div>
                                <div class="budget-max mono">/ \${formatNumber(dailyLimit)}</div>
                            </div>
                            <div class="budget-progress-track">
                                <div class="budget-progress-fill" style="width: \${dailyPct}%; background: \${dailyColor};"></div>
                            </div>
                            <div class="budget-footer">
                                <span>\${formatNumber(Math.max(0, dailyLimit - dailyTokens))} remaining</span>
                                <span class="mono">\${dailyPct.toFixed(0)}% used</span>
                            </div>
                        </div>
                    \`;

                    const monthlyBlock = isMonthlyUnlimited ? '' : \`
                        <!-- Monthly Budget Sub-Block -->
                        <div class="budget-sub-block">
                            <div class="budget-sub-header">
                                <span class="budget-sub-title">📅 Monthly / Cycle Budget</span>
                                <span class="budget-tag" style="font-size: 0.68rem; padding: 1px 6px;">\${monthlyPct.toFixed(1)}%</span>
                            </div>
                            <div class="budget-values">
                                <div class="budget-cur mono">\${formatNumber(monthlyTokens)}</div>
                                <div class="budget-max mono">/ \${formatNumber(monthlyLimit)}</div>
                            </div>
                            <div class="budget-progress-track">
                                <div class="budget-progress-fill" style="width: \${monthlyPct}%; background: \${monthlyColor};"></div>
                            </div>
                            <div class="budget-footer">
                                <span>\${formatNumber(Math.max(0, monthlyLimit - monthlyTokens))} remaining</span>
                                <span class="mono">\${monthlyPct.toFixed(0)}% used</span>
                            </div>
                        </div>
                    \`;

                    const divider = (!isDailyUnlimited && !isMonthlyUnlimited) ? '<div class="budget-sub-divider"></div>' : '';

                    cardsHtml += \`
                        <div class="budget-card">
                            <div class="budget-card-header">
                                <div class="budget-group-title">
                                    \${getProviderBrandIcon(prov.provider, 22)}
                                    <span>\${formatProviderName(prov.provider)}</span>
                                </div>
                            </div>
                            \${dailyBlock}
                            \${divider}
                            \${monthlyBlock}
                        </div>
                    \`;
                });
                grid.innerHTML = cardsHtml;
            } else {
                // Global Mode Cards
                const daily = budgetData.daily || {};
                const monthly = budgetData.monthly || {};

                const dailyTokens = daily.tokensUsed || 0;
                const dailyLimit = daily.tokenLimit || 0;
                const isDailyUnlimited = daily.isUnlimitedTokens;
                const dailyPct = (!isDailyUnlimited && dailyLimit > 0) ? Math.min(100, (dailyTokens / dailyLimit) * 100) : 0;
                const dailyColor = dailyPct >= 90 ? 'linear-gradient(90deg, #f43f5e, #e11d48)' : dailyPct >= 75 ? 'linear-gradient(90deg, #f59e0b, #d97706)' : 'linear-gradient(90deg, #38bdf8, #0284c7)';

                const monthlyTokens = monthly.tokensUsed || 0;
                const monthlyLimit = monthly.tokenLimit || 0;
                const isMonthlyUnlimited = monthly.isUnlimitedTokens;
                const monthlyPct = (!isMonthlyUnlimited && monthlyLimit > 0) ? Math.min(100, (monthlyTokens / monthlyLimit) * 100) : 0;
                const monthlyColor = monthlyPct >= 90 ? 'linear-gradient(90deg, #f43f5e, #e11d48)' : monthlyPct >= 75 ? 'linear-gradient(90deg, #f59e0b, #d97706)' : 'linear-gradient(90deg, #a855f7, #7c3aed)';

                // If both daily and monthly global budgets are unlimited, hide the entire budget section
                if (isDailyUnlimited && isMonthlyUnlimited) {
                    if (section) section.style.display = 'none';
                    return;
                }
                if (section) section.style.display = 'block';

                tierPill.style.display = 'none';
                subtitleEl.textContent = 'Real-time spend against configured global daily and monthly token limits';
                resetBadge.textContent = 'Reset: ' + (budgetData.resetMode || 'None') + (budgetData.resetMode === 'Custom' ? \` (Day \${budgetData.resetDay})\` : '');

                const dailyBlock = isDailyUnlimited ? '' : \`
                    <!-- Daily Budget Sub-Block -->
                    <div class="budget-sub-block">
                        <div class="budget-sub-header">
                            <span class="budget-sub-title">⚡ Daily Token Budget</span>
                            <span class="budget-tag" style="font-size: 0.68rem; padding: 1px 6px;">\${dailyPct.toFixed(1)}%</span>
                        </div>
                        <div class="budget-values">
                            <div class="budget-cur mono">\${formatNumber(dailyTokens)}</div>
                            <div class="budget-max mono">/ \${formatNumber(dailyLimit)}</div>
                        </div>
                        <div class="budget-progress-track">
                            <div class="budget-progress-fill" style="width: \${dailyPct}%; background: \${dailyColor};"></div>
                        </div>
                        <div class="budget-footer">
                            <span>\${formatNumber(Math.max(0, dailyLimit - dailyTokens))} remaining</span>
                            <span class="mono">\${dailyPct.toFixed(0)}% used</span>
                        </div>
                    </div>
                \`;

                const monthlyBlock = isMonthlyUnlimited ? '' : \`
                    <!-- Monthly Budget Sub-Block -->
                    <div class="budget-sub-block">
                        <div class="budget-sub-header">
                            <span class="budget-sub-title">📅 Monthly / Cycle Budget</span>
                            <span class="budget-tag" style="font-size: 0.68rem; padding: 1px 6px;">\${monthlyPct.toFixed(1)}%</span>
                        </div>
                        <div class="budget-values">
                            <div class="budget-cur mono">\${formatNumber(monthlyTokens)}</div>
                            <div class="budget-max mono">/ \${formatNumber(monthlyLimit)}</div>
                        </div>
                        <div class="budget-progress-track">
                            <div class="budget-progress-fill" style="width: \${monthlyPct}%; background: \${monthlyColor};"></div>
                        </div>
                        <div class="budget-footer">
                            <span>\${formatNumber(Math.max(0, monthlyLimit - monthlyTokens))} remaining</span>
                            <span class="mono">\${monthlyPct.toFixed(0)}% used</span>
                        </div>
                    </div>
                \`;

                const divider = (!isDailyUnlimited && !isMonthlyUnlimited) ? '<div class="budget-sub-divider"></div>' : '';

                const cardsHtml = \`
                    <div class="budget-card">
                        <div class="budget-card-header">
                            <div class="budget-group-title">
                                <span style="color: var(--accent-cyan);">⚡</span>
                                <span>Global Budget Quotas</span>
                            </div>
                            <span class="budget-tag">Global Cap</span>
                        </div>
                        \${dailyBlock}
                        \${divider}
                        \${monthlyBlock}
                    </div>
                \`;
                grid.innerHTML = cardsHtml;
            }
        }

        function renderTimelineChart(timeline) {
            const ctx = document.getElementById('timelineChart').getContext('2d');
            const labels = timeline.map(t => {
                const parts = t.date.split('-');
                return parts.length === 3 ? parts[1] + '/' + parts[2] : t.date;
            });

            const uncachedPromptData = timeline.map(t => t.uncachedPromptTokens !== undefined ? t.uncachedPromptTokens : Math.max(0, (t.promptTokens || 0) - (t.cachedTokens || 0)));
            const cachedData = timeline.map(t => t.cachedTokens || 0);
            const candidateData = timeline.map(t => t.candidateTokens || 0);

            if (timelineChart) timelineChart.destroy();

            const isLine = chartType === 'line';

            timelineChart = new Chart(ctx, {
                type: isLine ? 'line' : 'bar',
                data: {
                    labels: labels,
                    datasets: [
                        {
                            label: 'Input (Cached)',
                            data: cachedData,
                            backgroundColor: isLine ? 'rgba(4, 120, 87, 0.4)' : '#047857',
                            borderColor: '#047857',
                            borderWidth: isLine ? 2 : 0,
                            fill: isLine,
                            stack: 'tokens',
                            tension: 0.3,
                            maxBarThickness: 48,
                            borderRadius: isLine ? 0 : 2
                        },
                        {
                            label: 'Input (Uncached)',
                            data: uncachedPromptData,
                            backgroundColor: isLine ? 'rgba(16, 185, 129, 0.65)' : '#10b981',
                            borderColor: '#10b981',
                            borderWidth: isLine ? 2 : 0,
                            fill: isLine,
                            stack: 'tokens',
                            tension: 0.3,
                            maxBarThickness: 48,
                            borderRadius: isLine ? 0 : 2
                        },
                        {
                            label: 'Output',
                            data: candidateData,
                            backgroundColor: isLine ? 'rgba(168, 85, 247, 0.65)' : '#a855f7',
                            borderColor: '#a855f7',
                            borderWidth: isLine ? 2 : 0,
                            fill: isLine,
                            stack: 'tokens',
                            tension: 0.3,
                            maxBarThickness: 48,
                            borderRadius: isLine ? 0 : { topLeft: 4, topRight: 4, bottomLeft: 0, bottomRight: 0 }
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: {
                            position: 'top',
                            labels: { color: '#94a3b8', boxWidth: 12, font: { family: 'Plus Jakarta Sans', size: 11, weight: '600' } }
                        },
                        tooltip: {
                            backgroundColor: 'rgba(15, 23, 42, 0.95)',
                            titleColor: '#f8fafc',
                            bodyColor: '#e2e8f0',
                            borderColor: 'rgba(255, 255, 255, 0.12)',
                            borderWidth: 1,
                            padding: 10,
                            boxPadding: 4,
                            callbacks: {
                                labelColor: function(context) {
                                    const c = context.dataset.borderColor || context.dataset.backgroundColor;
                                    return {
                                        borderColor: c,
                                        backgroundColor: c
                                    };
                                },
                                label: function(context) {
                                    return context.dataset.label + ': ' + context.parsed.y.toLocaleString() + ' tokens';
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            stacked: true,
                            grid: { color: 'rgba(255, 255, 255, 0.05)' },
                            ticks: { color: '#64748b' }
                        },
                        y: {
                            stacked: true,
                            grid: { color: 'rgba(255, 255, 255, 0.05)' },
                            ticks: {
                                color: '#64748b',
                                callback: val => formatNumber(val)
                            }
                        }
                    }
                }
            });
        }

        function renderProviderChart(providerTokens, totalTokens) {
            const ctx = document.getElementById('providerPieChart').getContext('2d');
            const listEl = document.getElementById('provider-breakdown-list');

            const providers = Object.keys(providerTokens).sort((a, b) => (providerTokens[b] || 0) - (providerTokens[a] || 0));
            const dataVals = providers.map(p => providerTokens[p]);

            if (providerPieChart) providerPieChart.destroy();

            const colors = ['#38bdf8', '#a855f7', '#10b981', '#f59e0b', '#f43f5e', '#3b82f6', '#06b6d4'];

            if (providers.length === 0) {
                listEl.innerHTML = '<div style="color: var(--text-dim); font-size: 0.8rem; text-align: center; padding: 1rem;">No multi-provider usage recorded yet.</div>';
                return;
            }

            providerPieChart = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: providers.map(p => formatProviderName(p)),
                    datasets: [{
                        data: dataVals,
                        backgroundColor: colors.slice(0, providers.length),
                        borderWidth: 0,
                        hoverOffset: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '70%',
                    plugins: {
                        legend: { display: false }
                    }
                }
            });

            listEl.innerHTML = providers.map((p, idx) => {
                const count = providerTokens[p];
                const pct = totalTokens > 0 ? ((count / totalTokens) * 100).toFixed(1) : 0;
                const col = colors[idx % colors.length];
                return \`
                    <div class="breakdown-item">
                        <div class="breakdown-header">
                            <span style="display: flex; align-items: center; gap: 8px;">
                                \${getProviderBrandIcon(p, 16)}
                                <strong style="color: var(--text-main);">\${formatProviderName(p)}</strong>
                            </span>
                            <span class="mono" style="color: var(--text-muted);">\${formatNumber(count)} tokens (\${pct}%)</span>
                        </div>
                        <div class="progress-bar-bg">
                            <div class="progress-bar-fill" style="width: \${pct}%; background: \${col};"></div>
                        </div>
                    </div>
                \`;
            }).join('');
        }

        function renderToolChart(timeline) {
            const ctx = document.getElementById('toolChart').getContext('2d');
            const labels = timeline.map(t => t.date.split('-').slice(1).join('/'));

            if (toolChart) toolChart.destroy();

            toolChart = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [
                        {
                            label: 'Success',
                            data: timeline.map(t => t.toolSuccess || 0),
                            backgroundColor: 'rgba(16, 185, 129, 0.75)',
                            maxBarThickness: 48,
                            borderRadius: 4
                        },
                        {
                            label: 'Failed',
                            data: timeline.map(t => t.toolFailure || 0),
                            backgroundColor: 'rgba(244, 63, 94, 0.75)',
                            maxBarThickness: 48,
                            borderRadius: 4
                        },
                        {
                            label: 'Denied',
                            data: timeline.map(t => t.toolDenied || 0),
                            backgroundColor: 'rgba(245, 158, 11, 0.75)',
                            maxBarThickness: 48,
                            borderRadius: 4
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: { stacked: true, grid: { display: false } },
                        y: { stacked: true, grid: { color: 'rgba(255, 255, 255, 0.05)' } }
                    },
                    plugins: {
                        legend: { position: 'bottom' }
                    }
                }
            });
        }

        function renderCodeChart(timeline) {
            const ctx = document.getElementById('codeChart').getContext('2d');
            const labels = timeline.map(t => t.date.split('-').slice(1).join('/'));

            if (codeChart) codeChart.destroy();

            codeChart = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [
                        {
                            label: 'Lines Added (+)',
                            data: timeline.map(t => t.linesAdded || 0),
                            backgroundColor: 'rgba(56, 189, 248, 0.85)',
                            maxBarThickness: 48,
                            borderRadius: { topLeft: 4, topRight: 4, bottomLeft: 0, bottomRight: 0 },
                            stack: 'codeStack'
                        },
                        {
                            label: 'Lines Removed (-)',
                            data: timeline.map(t => -(t.linesRemoved || 0)),
                            backgroundColor: 'rgba(244, 63, 94, 0.85)',
                            maxBarThickness: 48,
                            borderRadius: { topLeft: 0, topRight: 0, bottomLeft: 4, bottomRight: 4 },
                            stack: 'codeStack'
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: {
                            stacked: true,
                            grid: { display: false },
                            ticks: { color: '#64748b' }
                        },
                        y: {
                            stacked: true,
                            grid: {
                                color: function(context) {
                                    if (context.tick && context.tick.value === 0) {
                                        return 'rgba(255, 255, 255, 0.25)';
                                    }
                                    return 'rgba(255, 255, 255, 0.05)';
                                }
                            },
                            ticks: {
                                color: '#64748b',
                                callback: function(val) {
                                    const abs = Math.abs(val);
                                    if (abs === 0) return '0';
                                    return (val > 0 ? '+' : '-') + formatNumber(abs);
                                }
                            }
                        }
                    },
                    plugins: {
                        legend: {
                            position: 'bottom',
                            labels: { color: '#94a3b8', boxWidth: 12, font: { family: 'Plus Jakarta Sans', size: 11, weight: '600' } }
                        },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    const val = context.raw;
                                    const abs = Math.abs(val);
                                    return (context.dataset.label || '') + ': ' + (val >= 0 ? '+' : '-') + abs.toLocaleString() + ' lines';
                                }
                            }
                        }
                    }
                }
            });
        }

        function getSortIndicator(field, currentField, currentOrder) {
            if (field !== currentField) {
                return '<span class="sort-icon" style="opacity: 0.35;">⇅</span>';
            }
            return currentOrder === 'asc'
                ? '<span class="sort-icon" style="color: var(--accent-cyan); opacity: 1; font-weight: bold;">↑</span>'
                : '<span class="sort-icon" style="color: var(--accent-cyan); opacity: 1; font-weight: bold;">↓</span>';
        }

        window.handleSort = function(field) {
            if (tableMode === 'daily') {
                if (dailySortField === field) {
                    dailySortOrder = dailySortOrder === 'asc' ? 'desc' : 'asc';
                } else {
                    dailySortField = field;
                    dailySortOrder = (field === 'date') ? 'desc' : 'desc';
                }
            } else if (tableMode === 'models') {
                if (modelSortField === field) {
                    modelSortOrder = modelSortOrder === 'asc' ? 'desc' : 'asc';
                } else {
                    modelSortField = field;
                    modelSortOrder = (field === 'model' || field === 'provider') ? 'asc' : 'desc';
                }
            } else if (tableMode === 'providers') {
                if (providerSortField === field) {
                    providerSortOrder = providerSortOrder === 'asc' ? 'desc' : 'asc';
                } else {
                    providerSortField = field;
                    providerSortOrder = (field === 'provider') ? 'asc' : 'desc';
                }
            } else {
                if (timedSortField === field) {
                    timedSortOrder = timedSortOrder === 'asc' ? 'desc' : 'asc';
                } else {
                    timedSortField = field;
                    timedSortOrder = (field === 'model' || field === 'provider') ? 'asc' : 'desc';
                }
            }
            if (rawData && rawData.timeline) {
                renderTable(filterTimelineByRange(rawData.timeline, activeRange));
            }
        };

        function renderTable(timeline) {
            const tableEl = document.getElementById('usage-table');
            const thead = document.getElementById('usage-table-head');
            const tbody = document.getElementById('usage-table-body');
            const titleEl = document.getElementById('table-view-title');
            const subtitleEl = document.getElementById('table-view-subtitle');
            const searchInput = document.getElementById('table-search');
            const filterText = (searchInput.value || '').toLowerCase();
            const showTtft = document.getElementById('show-ttft-check')?.checked || false;

            if (tableEl) {
                tableEl.className = 'table-' + tableMode;
            }

            const paginationContainer = document.getElementById('table-pagination-container');
            const paginationInfo = document.getElementById('pagination-info');
            const paginationControls = document.getElementById('pagination-controls');

            if (tableMode === 'daily') {
                if (paginationContainer) paginationContainer.style.display = 'none';
                titleEl.textContent = 'Daily Detailed Token Records (All 30 Days)';
                subtitleEl.textContent = 'Click any date to focus dashboard on that specific day';
                searchInput.placeholder = 'Filter by date...';

                // Daily table always shows all historical days (up to 30 days) unaffected by top time range filter
                const dailyData = (rawData && rawData.timeline) ? rawData.timeline : timeline;

                thead.innerHTML = \`
                    <tr>
                        <th class="sortable" onclick="handleSort('date')">Date \${getSortIndicator('date', dailySortField, dailySortOrder)}</th>
                        <th class="sortable" onclick="handleSort('promptTokens')">INPUT \${getSortIndicator('promptTokens', dailySortField, dailySortOrder)}</th>
                        <th class="sortable" onclick="handleSort('cachePct')">Cache % \${getSortIndicator('cachePct', dailySortField, dailySortOrder)}</th>
                        <th class="sortable" onclick="handleSort('candidateTokens')">OUTPUT \${getSortIndicator('candidateTokens', dailySortField, dailySortOrder)}</th>
                        <th class="sortable" onclick="handleSort('tokens')">Total Tokens \${getSortIndicator('tokens', dailySortField, dailySortOrder)}</th>
                        <th class="sortable" onclick="handleSort('cost')">Cost \${getSortIndicator('cost', dailySortField, dailySortOrder)}</th>
                        <th class="sortable" onclick="handleSort('toolSuccessRate')">Tool Success \${getSortIndicator('toolSuccessRate', dailySortField, dailySortOrder)}</th>
                        <th class="sortable col-code" onclick="handleSort('linesAdded')">Code Lines \${getSortIndicator('linesAdded', dailySortField, dailySortOrder)}</th>
                    </tr>
                \`;

                let rows = [...dailyData].filter(item => {
                    return !filterText || item.date.toLowerCase().includes(filterText);
                });

                rows.sort((a, b) => {
                    let valA, valB;
                    if (dailySortField === 'date') {
                        valA = new Date(a.date).getTime();
                        valB = new Date(b.date).getTime();
                    } else if (dailySortField === 'cachePct') {
                        valA = (a.promptTokens || 0) > 0 ? ((a.cachedTokens || 0) / (a.promptTokens || 1)) : 0;
                        valB = (b.promptTokens || 0) > 0 ? ((b.cachedTokens || 0) / (b.promptTokens || 1)) : 0;
                    } else if (dailySortField === 'linesAdded') {
                        valA = (a.linesAdded || 0) - (a.linesRemoved || 0);
                        valB = (b.linesAdded || 0) - (b.linesRemoved || 0);
                    } else {
                        valA = a[dailySortField] || 0;
                        valB = b[dailySortField] || 0;
                    }
                    return dailySortOrder === 'asc' ? (valA > valB ? 1 : -1) : (valA < valB ? 1 : -1);
                });

                if (rows.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; color: var(--text-dim); padding: 2rem;">No matching daily token records found.</td></tr>';
                    return;
                }

                // Collect all dates that fall inside the current active filter range for visual highlight
                const activeDatesSet = new Set(filterTimelineByRange((rawData && rawData.timeline) ? rawData.timeline : timeline, activeRange).map(d => d.date));

                tbody.innerHTML = rows.map(item => {
                    const total = item.tokens || 0;
                    const cached = item.cachedTokens || 0;
                    const prompt = item.promptTokens || 0;
                    const cand = item.candidateTokens || 0;
                    const cachePct = prompt > 0 ? ((cached / prompt) * 100).toFixed(1) : '0.0';
                    const isSelected = activeDatesSet.has(item.date);
                    const costDisplay = formatCost(item.cost);
                    const costTitle = buildCostTitle(item.costBreakdown, item.cost);

                    return \`
                        <tr>
                            <td class="mono">
                                <span class="date-link \${isSelected ? 'active' : ''}" onclick="selectCustomDate('\${item.date}')" title="Click to filter dashboard by \${item.date}">
                                    \${item.date}
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="opacity: \${isSelected ? '0.9' : '0.6'};"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </span>
                            </td>
                            <td class="mono" style="color: var(--accent-emerald);">\${formatNumber(prompt)}\${cached > 0 ? ' <span style="color: #059669; font-size: 0.85em;">(' + formatNumber(cached) + ' cached)</span>' : ''}</td>
                            <td>
                                <span class="badge-positive" style="font-size: 0.75rem;">\${cachePct}%</span>
                            </td>
                            <td class="mono" style="color: var(--accent-violet);">\${formatNumber(cand)}</td>
                            <td class="mono" style="font-weight: 700;">\${formatNumber(total)}</td>
                            <td class="mono" style="color: #fbbf24; font-weight: 600; cursor: default;" title="\${costTitle}">\${costDisplay}</td>
                            <td>
                                <span class="badge-info" style="font-size: 0.75rem;">\${item.toolSuccessRate}%</span>
                            </td>
                            <td class="mono col-code">
                                <span style="color: #38bdf8;">+\${formatNumber(item.linesAdded)}</span> /
                                <span style="color: #f43f5e;">-\${formatNumber(item.linesRemoved)}</span>
                            </td>
                        </tr>
                    \`;
                }).join('');
            } else if (tableMode === 'models') {
                if (paginationContainer) paginationContainer.style.display = 'none';
                titleEl.textContent = 'Model/Provider Token Statistics';
                subtitleEl.textContent = 'Stats per model';
                searchInput.placeholder = 'Filter by model or provider...';

                thead.innerHTML = \`
                    <tr>
                        <th class="sortable" onclick="handleSort('model')">Model \${getSortIndicator('model', modelSortField, modelSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('provider')">Provider \${getSortIndicator('provider', modelSortField, modelSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('promptTokens')">INPUT \${getSortIndicator('promptTokens', modelSortField, modelSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('cachePct')">Cache % \${getSortIndicator('cachePct', modelSortField, modelSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('candidateTokens')">OUTPUT \${getSortIndicator('candidateTokens', modelSortField, modelSortOrder)}</th>
                        \${showTtft ? \`<th class="sortable" onclick="handleSort('avgTtft')">Avg TTFT \${getSortIndicator('avgTtft', modelSortField, modelSortOrder)}</th>\` : ''}
                        <th class="sortable" onclick="handleSort('tokens')">Total Tokens \${getSortIndicator('tokens', modelSortField, modelSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('cost')">Cost \${getSortIndicator('cost', modelSortField, modelSortOrder)}</th>
                    </tr>
                \`;

                const modelMap = {};
                let aggregateTokens = 0;

                timeline.forEach(day => {
                    const models = day.models || {};
                    for (const prov in models) {
                        for (const m in models[prov]) {
                            const entry = models[prov][m] || {};
                            const key = prov + '___' + m;
                            if (!modelMap[key]) {
                                modelMap[key] = {
                                    model: m,
                                    provider: prov,
                                    tokens: 0,
                                    promptTokens: 0,
                                    candidateTokens: 0,
                                    cachedTokens: 0,
                                    cost: 0,
                                    ttftSum: 0,
                                    ttftCalls: 0
                                };
                            }
                            const tTok = entry.tokens || 0;
                            const tCand = entry.candidateTokens || 0;
                            const tPrompt = (entry.promptTokens !== undefined && entry.promptTokens !== null)
                                ? entry.promptTokens
                                : Math.max(0, tTok - tCand);
                            const tCache = entry.cachedTokens || 0;

                            modelMap[key].tokens += tTok;
                            modelMap[key].promptTokens += tPrompt;
                            modelMap[key].candidateTokens += tCand;
                            modelMap[key].cachedTokens += tCache;
                            modelMap[key].cost += (entry.cost || 0);
                            if (entry.costBreakdown || (day.models && day.models[prov] && day.models[prov][m] && day.models[prov][m].costBreakdown)) {
                                const bd = entry.costBreakdown || day.models[prov][m].costBreakdown;
                                if (!modelMap[key].costBreakdown) modelMap[key].costBreakdown = { inputCost: 0, outputCost: 0, cacheReadCost: 0, cacheWriteCost: 0 };
                                modelMap[key].costBreakdown.inputCost += (bd.inputCost || 0);
                                modelMap[key].costBreakdown.outputCost += (bd.outputCost || 0);
                                modelMap[key].costBreakdown.cacheReadCost += (bd.cacheReadCost || 0);
                                modelMap[key].costBreakdown.cacheWriteCost += (bd.cacheWriteCost || 0);
                            }
                            modelMap[key].ttftSum += (entry.ttftSum || 0);
                            modelMap[key].ttftCalls += (entry.ttftCalls || 0);
                            aggregateTokens += tTok;
                        }
                    }
                });

                let modelList = Object.values(modelMap).map(item => {
                    const cachePct = item.promptTokens > 0
                        ? ((item.cachedTokens / item.promptTokens) * 100).toFixed(1)
                        : (item.tokens > 0 ? ((item.cachedTokens / item.tokens) * 100).toFixed(1) : '0.0');
                    const avgTtft = item.ttftCalls > 0 ? Math.round(item.ttftSum / item.ttftCalls) : 0;
                    return {
                        ...item,
                        avgTtft,
                        cachePct: parseFloat(cachePct)
                    };
                });

                modelList.sort((a, b) => {
                    let valA = a[modelSortField];
                    let valB = b[modelSortField];
                    if (modelSortField === 'model' || modelSortField === 'provider') {
                        valA = (valA || '').toLowerCase();
                        valB = (valB || '').toLowerCase();
                        return modelSortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
                    } else {
                        valA = valA || 0;
                        valB = valB || 0;
                        return modelSortOrder === 'asc' ? (valA > valB ? 1 : -1) : (valA < valB ? 1 : -1);
                    }
                });

                if (filterText) {
                    modelList = modelList.filter(m => {
                        return m.model.toLowerCase().includes(filterText) ||
                            m.provider.toLowerCase().includes(filterText) ||
                            formatProviderName(m.provider).toLowerCase().includes(filterText);
                    });
                }

                if (modelList.length === 0) {
                    tbody.innerHTML = \`<tr><td colspan="\${showTtft ? 8 : 7}" style="text-align: center; color: var(--text-dim); padding: 2rem;">No matching models found.</td></tr>\`;
                    return;
                }

                tbody.innerHTML = modelList.map(m => {
                    const ttftVal = m.avgTtft > 0 ? (m.avgTtft >= 1000 ? (m.avgTtft / 1000).toFixed(2) + 's' : m.avgTtft + 'ms') : '-';
                    const costDisplay = formatCost(m.cost);
                    const costTitle = buildCostTitle(m.costBreakdown || (rawData && rawData.modelBreakdowns && rawData.modelBreakdowns[m.provider + '___' + m.model]?.breakdown), m.cost);
                    return \`
                        <tr>
                            <td class="mono" style="font-weight: 600; color: var(--text-main);">
                                <span style="display: inline-flex; align-items: center; gap: 8px;">
                                    \${getProviderBrandIcon(m.provider, 16)}
                                    <span title="\${m.model}">\${getModelBaseName(m.model)}</span>
                                </span>
                            </td>
                            <td>
                                <span class="badge-info" style="font-size: 0.75rem; display: inline-flex; align-items: center; gap: 5px;">
                                    \${formatProviderName(m.provider)}
                                </span>
                            </td>
                            <td class="mono" style="color: var(--accent-emerald);">\${formatNumber(m.promptTokens)}\${m.cachedTokens > 0 ? ' <span style="color: #059669; font-size: 0.85em;">(' + formatNumber(m.cachedTokens) + ' cached)</span>' : ''}</td>
                            <td>
                                <span class="badge-positive" style="font-size: 0.75rem;">\${m.cachePct}%</span>
                            </td>
                            <td class="mono" style="color: var(--accent-violet);">\${formatNumber(m.candidateTokens)}</td>
                            \${showTtft ? \`<td class="mono" style="color: var(--accent-amber); font-size: 0.8rem;">\${ttftVal}</td>\` : ''}
                            <td class="mono" style="font-weight: 700; color: var(--text-main);">\${formatNumber(m.tokens)}</td>
                            <td class="mono" style="color: #fbbf24; font-weight: 600; cursor: default;" title="\${costTitle}">\${costDisplay}</td>
                        </tr>
                    \`;
                }).join('');
            } else if (tableMode === 'providers') {
                if (paginationContainer) paginationContainer.style.display = 'none';
                titleEl.textContent = 'Used Providers Statistics';
                subtitleEl.textContent = 'Stats per provider';
                searchInput.placeholder = 'Filter by provider...';

                thead.innerHTML = '<tr>' +
                    '<th class=sortable onclick=handleSort(&#39;provider&#39;)>Provider ' + getSortIndicator('provider', providerSortField, providerSortOrder) + '</th>' +
                    '<th class=sortable onclick=handleSort(&#39;requests&#39;)>Requests ' + getSortIndicator('requests', providerSortField, providerSortOrder) + '</th>' +
                    '<th class=sortable onclick=handleSort(&#39;promptTokens&#39;)>INPUT ' + getSortIndicator('promptTokens', providerSortField, providerSortOrder) + '</th>' +
                    '<th class=sortable onclick=handleSort(&#39;cachePct&#39;)>Cache % ' + getSortIndicator('cachePct', providerSortField, providerSortOrder) + '</th>' +
                    '<th class=sortable onclick=handleSort(&#39;candidateTokens&#39;)>OUTPUT ' + getSortIndicator('candidateTokens', providerSortField, providerSortOrder) + '</th>' +
                    '<th class=sortable onclick=handleSort(&#39;tokens&#39;)>Total Tokens ' + getSortIndicator('tokens', providerSortField, providerSortOrder) + '</th>' +
                    '<th class=sortable onclick=handleSort(&#39;cost&#39;)>Cost ' + getSortIndicator('cost', providerSortField, providerSortOrder) + '</th>' +
                    '</tr>';

                const provMap = {};
                let grandTokens = 0;
                timeline.forEach(day => {
                    const reqs = day.providerRequests || {};
                    const models = day.models || {};
                    const provSet = new Set([...Object.keys(reqs), ...Object.keys(models)]);
                    provSet.forEach(prov => {
                        if (!provMap[prov]) {
                            provMap[prov] = { provider: prov, requests: 0, tokens: 0, cachedTokens: 0, candidateTokens: 0, promptTokens: 0, cost: 0 };
                        }
                        provMap[prov].requests += reqs[prov] || 0;
                        const provModels = models[prov] || {};
                        for (const m in provModels) {
                            const entry = provModels[m] || {};
                            const tTok = entry.tokens || 0;
                            const tCand = entry.candidateTokens || 0;
                            provMap[prov].tokens += tTok;
                            provMap[prov].candidateTokens += tCand;
                            provMap[prov].cachedTokens += (entry.cachedTokens || 0);
                            provMap[prov].promptTokens += Math.max(0, tTok - tCand);
                            provMap[prov].cost += (entry.cost || 0);
                            if (entry.costBreakdown) {
                                if (!provMap[prov].costBreakdown) provMap[prov].costBreakdown = { inputCost: 0, outputCost: 0, cacheReadCost: 0, cacheWriteCost: 0 };
                                provMap[prov].costBreakdown.inputCost += (entry.costBreakdown.inputCost || 0);
                                provMap[prov].costBreakdown.outputCost += (entry.costBreakdown.outputCost || 0);
                                provMap[prov].costBreakdown.cacheReadCost += (entry.costBreakdown.cacheReadCost || 0);
                                provMap[prov].costBreakdown.cacheWriteCost += (entry.costBreakdown.cacheWriteCost || 0);
                            }
                            grandTokens += tTok;
                        }
                    });
                });

                let provList = Object.values(provMap).map(item => {
                    const cachePct = item.promptTokens > 0 ? ((item.cachedTokens / item.promptTokens) * 100).toFixed(1) : '0.0';
                    return { ...item, cachePct: parseFloat(cachePct) };
                });

                provList.sort((a, b) => {
                    let valA = a[providerSortField];
                    let valB = b[providerSortField];
                    if (providerSortField === 'provider') {
                        valA = (valA || '').toLowerCase();
                        valB = (valB || '').toLowerCase();
                        return providerSortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
                    }
                    valA = valA || 0;
                    valB = valB || 0;
                    return providerSortOrder === 'asc' ? (valA > valB ? 1 : -1) : (valA < valB ? 1 : -1);
                });

                if (filterText) {
                    provList = provList.filter(p =>
                        p.provider.toLowerCase().includes(filterText) ||
                        formatProviderName(p.provider).toLowerCase().includes(filterText)
                    );
                }

                if (provList.length === 0) {
                    tbody.innerHTML = '<tr><td colspan=7 style=text-align:center;color:var(--text-dim);padding:2rem;>No provider data for this range.</td></tr>';
                    return;
                }

                tbody.innerHTML = provList.map(function(p) {
                    var sharePct = grandTokens > 0 ? ((p.tokens / grandTokens) * 100).toFixed(1) : '0.0';
                    var cachedTxt = p.cachedTokens > 0 ? ' <span style=color:#059669;font-size:0.85em;>(' + formatNumber(p.cachedTokens) + ' cached)</span>' : '';
                    var costTxt = formatCost(p.cost);
                    var costTitleProv = buildCostTitle(p.costBreakdown || (rawData && rawData.provBreakdowns && rawData.provBreakdowns[p.provider]?.breakdown), p.cost);
                    return '<tr><td><span class=badge-info style=font-size:0.75rem;display:inline-flex;align-items:center;gap:6px;>' + getProviderBrandIcon(p.provider, 16) + ' ' + formatProviderName(p.provider) + '</span></td>' +
                        '<td class=mono style=font-weight:700;color:var(--accent-amber);>' + p.requests.toLocaleString() + '</td>' +
                        '<td class=mono style=color:var(--accent-emerald);>' + formatNumber(p.promptTokens) + cachedTxt + '</td>' +
                        '<td><span class=badge-positive style=font-size:0.75rem;>' + p.cachePct + '%</span></td>' +
                        '<td class=mono style=color:var(--accent-violet);>' + formatNumber(p.candidateTokens) + '</td>' +
                        '<td class=mono style=font-weight:700;color:var(--text-main);>' + formatNumber(p.tokens) + ' <span style=color:var(--text-muted);font-size:0.75em;font-weight:500;>(' + sharePct + '%)</span></td>' +
                        '<td class=mono style="color:#fbbf24;font-weight:600;cursor:default;" title="' + costTitleProv + '">' + costTxt + '</td></tr>';
                }).join('');
            } else if (tableMode === 'timed') {
                titleEl.textContent = 'Per-Request Timed Log';
                subtitleEl.textContent = 'Each API Call';
                searchInput.placeholder = 'Filter by model, provider or time...';

                thead.innerHTML = \`
                    <tr>
                        <th class="sortable" onclick="handleSort('time')">Time \${getSortIndicator('time', timedSortField, timedSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('provider')">Provider \${getSortIndicator('provider', timedSortField, timedSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('model')">Model \${getSortIndicator('model', timedSortField, timedSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('input')">Input (Cached) \${getSortIndicator('input', timedSortField, timedSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('cachePct')">Cache % \${getSortIndicator('cachePct', timedSortField, timedSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('output')">Output \${getSortIndicator('output', timedSortField, timedSortOrder)}</th>
                        \${showTtft ? \`<th class="sortable" onclick="handleSort('ttft')">TTFT \${getSortIndicator('ttft', timedSortField, timedSortOrder)}</th>\` : ''}
                        <th class="sortable" onclick="handleSort('total')">Total \${getSortIndicator('total', timedSortField, timedSortOrder)}</th>
                        <th class="sortable" onclick="handleSort('cost')">Cost \${getSortIndicator('cost', timedSortField, timedSortOrder)}</th>
                    </tr>
                \`;

                const timed = (rawData && Array.isArray(rawData.timed)) ? rawData.timed : [];
                let trows = timed.map(e => ({
                    time: e.time || '',
                    provider: e.provider || 'unknown',
                    model: e.model || 'unknown',
                    input: Number(e.input) || 0,
                    cached: Number(e.cached) || 0,
                    output: Number(e.output) || 0,
                    reasoning: Number(e.reasoning) || 0,
                    cost: Number(e.cost) || 0,
                    costBreakdown: e.costBreakdown || null,
                    ttft: Number(e.ttft) || 0
                }));

                trows.forEach(r => {
                    r.total = r.input + r.output;
                    r.cachePct = r.input > 0 ? (r.cached / r.input) * 100 : 0;
                    const _pad = (n) => String(n).padStart(2, '0');
                    const _d = new Date(r.time);
                    const _h24 = _d.getHours();
                    const _am = _h24 >= 12 ? 'PM' : 'AM';
                    const _h12 = _h24 % 12 || 12;
                    r.timeDisplay = _d.getFullYear() + '-' + _pad(_d.getMonth() + 1) + '-' + _pad(_d.getDate()) + ' ' + _pad(_h12) + ':' + _pad(_d.getMinutes()) + ' ' + _am;
                });

                if (filterText) {
                    trows = trows.filter(r =>
                        r.time.toLowerCase().includes(filterText) ||
                        r.model.toLowerCase().includes(filterText) ||
                        r.provider.toLowerCase().includes(filterText) ||
                        formatProviderName(r.provider).toLowerCase().includes(filterText)
                    );
                }

                trows.sort((a, b) => {
                    let valA = a[timedSortField];
                    let valB = b[timedSortField];
                    if (timedSortField === 'time') {
                        valA = new Date(a.time).getTime();
                        valB = new Date(b.time).getTime();
                    } else if (timedSortField === 'model' || timedSortField === 'provider') {
                        valA = (valA || '').toLowerCase();
                        valB = (valB || '').toLowerCase();
                        return timedSortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
                    } else {
                        valA = valA || 0;
                        valB = valB || 0;
                    }
                    return timedSortOrder === 'asc' ? (valA > valB ? 1 : -1) : (valA < valB ? 1 : -1);
                });

                if (trows.length === 0) {
                    tbody.innerHTML = \`<tr><td colspan="\${showTtft ? 9 : 8}" style="text-align: center; color: var(--text-dim); padding: 2rem;">No per-call records yet. Make a request and refresh.</td></tr>\`;
                    if (paginationContainer) paginationContainer.style.display = 'none';
                    return;
                }

                const totalItems = trows.length;
                const totalPages = Math.ceil(totalItems / timedPageSize);
                if (timedCurrentPage > totalPages) timedCurrentPage = totalPages;
                if (timedCurrentPage < 1) timedCurrentPage = 1;

                const startIdx = (timedCurrentPage - 1) * timedPageSize;
                const endIdx = Math.min(startIdx + timedPageSize, totalItems);
                const pageRows = trows.slice(startIdx, endIdx);

                tbody.innerHTML = pageRows.map(r => {
                    const ttftVal = r.ttft > 0 ? (r.ttft >= 1000 ? (r.ttft / 1000).toFixed(2) + 's' : r.ttft + 'ms') : '-';
                    const costDisplay = formatCost(r.cost);
                    const costTitle = buildCostTitle(r.costBreakdown, r.cost);
                    return \`
                        <tr>
                            <td class="mono" style="font-size: 0.75rem; color: var(--text-muted);">\${r.timeDisplay}</td>
                            <td>
                                <span class="badge-info" style="font-size: 0.72rem; display: inline-flex; align-items: center; gap: 5px;">
                                    \${getProviderBrandIcon(r.provider, 14)}
                                    \${formatProviderName(r.provider)}
                                </span>
                            </td>
                            <td class="mono" style="font-weight: 600; color: var(--text-main); font-size: 0.8rem;" title="\${r.model}">\${getModelBaseName(r.model)}</td>
                            <td class="mono" style="color: var(--accent-emerald);">\${formatNumber(r.input)}\${r.cached > 0 ? ' <span style="color: #059669;">(' + formatNumber(r.cached) + ' cached)</span>' : ''}</td>
                            <td><span class="badge-positive" style="font-size: 0.72rem;">\${r.cachePct.toFixed(1)}%</span></td>
                            <td class="mono" style="color: var(--accent-violet);">\${formatNumber(r.output)}\${r.reasoning > 0 ? ' <span style="color: #8b5cf6; font-size: 0.75rem;">(' + formatNumber(r.reasoning) + ' thinking)</span>' : ''}</td>
                            \${showTtft ? \`<td class="mono" style="color: var(--accent-amber); font-size: 0.8rem;">\${ttftVal}</td>\` : ''}
                            <td class="mono" style="font-weight: 700;">\${formatNumber(r.total)}</td>
                            <td class="mono" style="color: #fbbf24; font-weight: 600; cursor: default;" title="\${costTitle}">\${costDisplay}</td>
                        </tr>
                    \`;
                }).join('');

                if (paginationContainer && paginationInfo && paginationControls) {
                    paginationContainer.style.display = 'flex';
                    paginationInfo.innerHTML = \`Showing <strong>\${startIdx + 1}–\${endIdx}</strong> of <strong>\${totalItems}</strong> calls (<strong>\${timedPageSize}</strong> per page)\`;

                    if (totalPages <= 1) {
                        paginationControls.innerHTML = '';
                    } else {
                        let btnsHtml = '';
                        btnsHtml += \`<button class="page-btn" onclick="goToTimedPage(1)" \${timedCurrentPage === 1 ? 'disabled' : ''} title="First Page">«</button>\`;
                        btnsHtml += \`<button class="page-btn" onclick="goToTimedPage(\${timedCurrentPage - 1})" \${timedCurrentPage === 1 ? 'disabled' : ''} title="Previous Page">‹</button>\`;

                        let startP = Math.max(1, timedCurrentPage - 2);
                        let endP = Math.min(totalPages, startP + 4);
                        if (endP - startP < 4) {
                            startP = Math.max(1, endP - 4);
                        }

                        for (let p = startP; p <= endP; p++) {
                            btnsHtml += \`<button class="page-btn \${p === timedCurrentPage ? 'active' : ''}" onclick="goToTimedPage(\${p})">\${p}</button>\`;
                        }

                        btnsHtml += \`<button class="page-btn" onclick="goToTimedPage(\${timedCurrentPage + 1})" \${timedCurrentPage === totalPages ? 'disabled' : ''} title="Next Page">›</button>\`;
                        btnsHtml += \`<button class="page-btn" onclick="goToTimedPage(\${totalPages})" \${timedCurrentPage === totalPages ? 'disabled' : ''} title="Last Page">»</button>\`;

                        paginationControls.innerHTML = btnsHtml;
                    }
                }
            }
        }

        window.selectCustomDate = function(targetDate) {
            if (!targetDate) return;
            const fromInput = document.getElementById('date-from');
            const toInput = document.getElementById('date-to');
            if (fromInput) fromInput.value = targetDate;
            if (toInput) toInput.value = targetDate;
            customStartDate = targetDate;
            customEndDate = targetDate;

            document.querySelectorAll('#range-tabs .tab-btn').forEach(b => b.classList.remove('active'));
            const customBtn = document.querySelector('#range-tabs .tab-btn[data-range="custom"]');
            if (customBtn) customBtn.classList.add('active');

            activeRange = 'custom';
            const customContainer = document.getElementById('custom-date-container');
            if (customContainer) {
                customContainer.style.display = 'flex';
                customContainer.classList.add('active');
            }

            renderDashboard();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        window.goToTimedPage = function(page) {
            timedCurrentPage = page;
            if (rawData && rawData.timeline) {
                renderTable(filterTimelineByRange(rawData.timeline, activeRange));
            }
        };

        function exportCsv() {
            if (!rawData || !rawData.timeline) return;
            const filtered = filterTimelineByRange(rawData.timeline, activeRange);
            const headers = ['Date', 'TotalTokens', 'PromptTokens', 'CandidateTokens', 'CachedTokens', 'CachePercent', 'AgentRequests', 'BackgroundRequests', 'ToolSuccess', 'ToolFailure', 'ToolDenied', 'LinesAdded', 'LinesRemoved'];
            const csvRows = [headers.join(',')];

            filtered.forEach(t => {
                const total = t.tokens || 0;
                const cached = t.cachedTokens || 0;
                const cachePct = total > 0 ? ((cached / total) * 100).toFixed(1) : '0.0';
                const row = [
                    t.date,
                    total,
                    t.promptTokens || 0,
                    t.candidateTokens || 0,
                    cached,
                    cachePct,
                    t.agent || 0,
                    t.background || 0,
                    t.toolSuccess || 0,
                    t.toolFailure || 0,
                    t.toolDenied || 0,
                    t.linesAdded || 0,
                    t.linesRemoved || 0
                ];
                csvRows.push(row.join(','));
            });

            const rangeLabel = activeRange === 'custom' ? \`custom-\${document.getElementById('date-from')?.value || 'start'}_to_\${document.getElementById('date-to')?.value || 'end'}\` : activeRange;
            const blob = new Blob([csvRows.join('\\n')], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = \`fluxflow-token-usage-\${rangeLabel}-\${new Date().toISOString().split('T')[0]}.csv\`;
            a.click();
            URL.revokeObjectURL(url);
        }

        function initDatePicker() {
            const today = new Date();
            const minDate = new Date(today.getTime() - 29 * 24 * 60 * 60 * 1000);
            const todayStr = today.toISOString().split('T')[0];
            const minStr = minDate.toISOString().split('T')[0];

            const fromInput = document.getElementById('date-from');
            const toInput = document.getElementById('date-to');
            if (fromInput && toInput) {
                fromInput.min = minStr;
                fromInput.max = todayStr;
                toInput.min = minStr;
                toInput.max = todayStr;

                const defaultFrom = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
                fromInput.value = defaultFrom;
                toInput.value = todayStr;
                customStartDate = defaultFrom;
                customEndDate = todayStr;

                fromInput.addEventListener('change', () => {
                    customStartDate = fromInput.value;
                    if (toInput.value && customStartDate > toInput.value) {
                        toInput.value = customStartDate;
                        customEndDate = customStartDate;
                    }
                    if (activeRange === 'custom') renderDashboard();
                });

                toInput.addEventListener('change', () => {
                    customEndDate = toInput.value;
                    if (fromInput.value && customEndDate < fromInput.value) {
                        fromInput.value = customEndDate;
                        customStartDate = customEndDate;
                    }
                    if (activeRange === 'custom') renderDashboard();
                });
            }
        }

        document.querySelectorAll('#range-tabs .tab-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                document.querySelectorAll('#range-tabs .tab-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                activeRange = btn.dataset.range;
                const customContainer = document.getElementById('custom-date-container');
                if (customContainer) {
                    customContainer.style.display = activeRange === 'custom' ? 'flex' : 'none';
                    if (activeRange === 'custom') customContainer.classList.add('active');
                    else customContainer.classList.remove('active');
                }
                renderDashboard();
            });
        });

        document.querySelectorAll('#table-mode-tabs .tab-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                document.querySelectorAll('#table-mode-tabs .tab-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                tableMode = btn.dataset.tableMode;
                if (rawData && rawData.timeline) {
                    renderTable(filterTimelineByRange(rawData.timeline, activeRange));
                }
            });
        });

        document.querySelectorAll('.chart-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.chart-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                chartType = btn.dataset.chartType;
                if (rawData && rawData.timeline) {
                    renderTimelineChart(filterTimelineByRange(rawData.timeline, activeRange));
                }
            });
        });

        document.getElementById('btn-refresh').addEventListener('click', fetchData);
        document.getElementById('btn-export-csv').addEventListener('click', exportCsv);
        document.getElementById('table-search').addEventListener('input', () => {
            timedCurrentPage = 1;
            if (rawData && rawData.timeline) {
                renderTable(filterTimelineByRange(rawData.timeline, activeRange));
            }
        });
        document.getElementById('show-ttft-check').addEventListener('change', () => {
            if (rawData && rawData.timeline) {
                renderTable(filterTimelineByRange(rawData.timeline, activeRange));
            }
        });

        setInterval(() => {
            if (document.getElementById('auto-refresh-check').checked) {
                fetchData();
            }
        }, 33000);

        initDatePicker();
        fetchData();
    </script>
</body>
</html>`;
}

/**
 * Starts the HTTP server if not already running.
 */
export async function startUsageServer(preferredPort = 52140) {
    if (activeServer && activePort) {
        return { port: activePort, url: `http://localhost:${activePort}`, isNew: false };
    }

    const server = http.createServer(async (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

        if (url.pathname === '/api/usage') {
            try {
                await purgeTimedUsage();
                const data = await getAllUsageData();
                data.timed = await getTimedUsage(30);

                if (Array.isArray(data.timed)) {
                    // Map of date -> breakdown aggregator
                    const dayBreakdowns = {};
                    // Map of "prov___model" -> breakdown aggregator
                    const modelBreakdowns = {};
                    // Map of prov -> breakdown aggregator
                    const provBreakdowns = {};

                    const addBD = (target, bd, cost) => {
                        if (!target.breakdown) target.breakdown = { inputCost: 0, outputCost: 0, cacheReadCost: 0, cacheWriteCost: 0 };
                        if (bd) {
                            target.breakdown.inputCost += Number(bd.inputCost) || 0;
                            target.breakdown.outputCost += Number(bd.outputCost) || 0;
                            target.breakdown.cacheReadCost += Number(bd.cacheReadCost) || 0;
                            target.breakdown.cacheWriteCost += Number(bd.cacheWriteCost) || 0;
                        }
                        target.cost = (target.cost || 0) + (Number(cost) || 0);
                    };

                    data.timed.forEach(entry => {
                        entry.cost = Number((entry.cost || 0).toFixed(6));
                        const dStr = entry.time ? entry.time.slice(0, 10) : '';
                        const p = entry.provider || 'unknown';
                        const m = entry.model || 'unknown';
                        const pmKey = p + '___' + m;

                        if (dStr) {
                            if (!dayBreakdowns[dStr]) dayBreakdowns[dStr] = { breakdown: null, cost: 0 };
                            addBD(dayBreakdowns[dStr], entry.costBreakdown, entry.cost);
                        }
                        if (!modelBreakdowns[pmKey]) modelBreakdowns[pmKey] = { breakdown: null, cost: 0 };
                        addBD(modelBreakdowns[pmKey], entry.costBreakdown, entry.cost);

                        if (!provBreakdowns[p]) provBreakdowns[p] = { breakdown: null, cost: 0 };
                        addBD(provBreakdowns[p], entry.costBreakdown, entry.cost);
                    });

                    if (data.timeline) {
                        for (const day of data.timeline) {
                            day.cost = Number((day.cost || 0).toFixed(6));
                            if (dayBreakdowns[day.date] && dayBreakdowns[day.date].breakdown) {
                                day.costBreakdown = dayBreakdowns[day.date].breakdown;
                            }
                        }
                    }

                    data.modelBreakdowns = modelBreakdowns;
                    data.provBreakdowns = provBreakdowns;
                } else if (data.timeline) {
                    for (const day of data.timeline) {
                        day.cost = Number((day.cost || 0).toFixed(6));
                    }
                }

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify(data));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
            }
            return;
        }

        if (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/usage') {
            const html = generateDashboardHtml();
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
            return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
    });

    const listenOnAvailablePort = (startPort) => {
        return new Promise((resolve, reject) => {
            const tryPort = (port) => {
                server.once('error', (err) => {
                    if (err.code === 'EADDRINUSE') {
                        tryPort(port + 1);
                    } else {
                        reject(err);
                    }
                });

                server.listen(port, '127.0.0.1', () => {
                    activeServer = server;
                    activePort = port;
                    resolve(port);
                });
            };
            tryPort(startPort);
        });
    };

    const port = await listenOnAvailablePort(preferredPort);
    const serverUrl = `http://localhost:${port}`;

    return { port, url: serverUrl, isNew: true };
}

/**
 * Opens the usage dashboard in the default browser.
 */
export async function openUsageDashboard(port = 52140) {
    const { url, isNew } = await startUsageServer(port);

    const platform = process.platform;
    const command = platform === 'win32' ? 'start' : platform === 'darwin' ? 'open' : 'xdg-open';

    try {
        exec(`${command} ${url}`);
    } catch (e) { }

    return { url, port: activePort, isNew };
}
