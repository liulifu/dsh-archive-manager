window.__ModuleLoader__.load({
	id: "dsh-archive-manager",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let primitives = require("@deepseek-ai/dsh-client-ui-primitives");

		//#region config
		/** Host route that unarchives and restarts the GUI (see lib/index.js). */
		const RESTORE_URL = "/__dsh-archive-manager/restore";
		//#endregion

		//#region styles
		const sectionStyle = {
			maxWidth: "720px",
			color: "var(--dsw-alias-label-primary)",
			flexDirection: "column",
			gap: "12px",
			display: "flex"
		};
		const titleRowStyle = {
			display: "flex",
			alignItems: "center",
			gap: "8px"
		};
		const titleStyle = {
			margin: "0",
			fontSize: "18px",
			fontWeight: 600
		};
		const introStyle = {
			color: "var(--dsw-alias-label-tertiary)",
			margin: "0",
			fontSize: "13px",
			lineHeight: "20px"
		};
		const toolbarStyle = {
			display: "flex",
			alignItems: "center",
			justifyContent: "space-between",
			gap: "10px",
			marginTop: "4px"
		};
		const selectAllStyle = {
			display: "flex",
			alignItems: "center",
			gap: "6px",
			cursor: "pointer",
			color: "var(--dsw-alias-label-secondary)",
			fontSize: "13px",
			lineHeight: "20px",
			userSelect: "none"
		};
		const countStyle = {
			color: "var(--dsw-alias-label-tertiary)",
			fontSize: "12px",
			lineHeight: "18px"
		};
		const primaryBtnStyle = {
			background: "var(--dsw-alias-brand-primary)",
			color: "var(--dsw-alias-bg-layer-3)",
			border: "none",
			borderRadius: "8px",
			padding: "7px 14px",
			fontSize: "13px",
			fontWeight: 500,
			lineHeight: "20px",
			cursor: "pointer",
			fontFamily: "inherit"
		};
		const primaryBtnDisabledStyle = {
			...primaryBtnStyle,
			opacity: 0.45,
			cursor: "default"
		};
		const listStyle = {
			listStyle: "none",
			margin: "0",
			padding: "0",
			flexDirection: "column",
			display: "flex"
		};
		const rowStyle = {
			borderBottom: "1px solid var(--dsw-alias-border-l2)",
			alignItems: "center",
			gap: "10px",
			padding: "12px 0",
			display: "flex"
		};
		const rowLabelStyle = {
			display: "flex",
			alignItems: "center",
			gap: "10px",
			flex: "1",
			minWidth: "0",
			cursor: "pointer"
		};
		const rowTextStyle = {
			flexDirection: "column",
			flex: "1",
			minWidth: "0",
			gap: "2px",
			display: "flex"
		};
		const rowTitleStyle = {
			color: "var(--dsw-alias-label-primary)",
			fontSize: "14px",
			lineHeight: "20px",
			whiteSpace: "nowrap",
			textOverflow: "ellipsis",
			overflow: "hidden"
		};
		const rowIdStyle = {
			color: "var(--dsw-alias-label-quaternary)",
			fontSize: "11px",
			lineHeight: "16px",
			whiteSpace: "nowrap",
			textOverflow: "ellipsis",
			overflow: "hidden",
			fontFamily: "monospace"
		};
		const checkboxStyle = {
			accentColor: "var(--dsw-alias-brand-primary)",
			flex: "none"
		};
		const statusStyle = {
			borderRadius: "8px",
			padding: "8px 10px",
			fontSize: "12px",
			lineHeight: "18px"
		};
		const restartingStyle = {
			...statusStyle,
			background: "var(--dsw-alias-fill-tsp-secondary)",
			color: "var(--dsw-alias-label-secondary)"
		};
		const errorStyle = {
			...statusStyle,
			background: "var(--dsw-alias-state-error-secondary, rgba(255,80,80,0.12))",
			color: "var(--dsw-alias-state-error-primary)"
		};
		const emptyStyle = {
			color: "var(--dsw-alias-label-tertiary)",
			fontSize: "13px",
			lineHeight: "20px",
			padding: "24px 0",
			textAlign: "center"
		};
		//#endregion

		//#region section
		/**
		* The 归档管理 settings section: lists every archived session with its
		* title (sessions store) — multi-select — and a restore button that
		* unarchives the selection and restarts the GUI.
		* @param props - composed slot props (useSessions/useWorkspaces come from
		*   the standard kit; restore comes from this plugin's inject face).
		* @returns the section element.
		*/
		function ArchiveManagerSection({ useSessions, useWorkspaces, restore }) {
			const sessions = useSessions((state) => state);
			const workspaces = useWorkspaces((state) => state);
			const archivedIds = workspaces.archivedSessionIds ?? [];
			const [selected, setSelected] = react.useState(() => new Set());
			const [phase, setPhase] = react.useState("idle"); // idle | restarting
			const [error, setError] = react.useState(null);

			const rows = archivedIds.map((id) => {
				const summary = sessions.byId?.[id];
				return {
					id,
					title: summary?.title ?? summary?.displayTitle ?? id,
					updatedAt: summary?.updatedAt
				};
			}).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

			const busy = phase === "restarting";

			const toggle = (id) => {
				setSelected((previous) => {
					const next = new Set(previous);
					if (next.has(id)) next.delete(id);
					else next.add(id);
					return next;
				});
			};
			const toggleAll = () => {
				setSelected((previous) => previous.size === rows.length && rows.length > 0
					? new Set()
					: new Set(rows.map((row) => row.id)));
			};
			const onRestore = async () => {
				if (selected.size === 0 || busy) return;
				setError(null);
				setPhase("restarting");
				const sessionIds = [...selected];
				try {
					const response = await fetch(RESTORE_URL, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ sessionIds })
					});
					if (!response.ok) {
						let message = `恢复请求失败（HTTP ${response.status}）`;
						try {
							const data = await response.json();
							if (data && typeof data.error === "string") message = data.error;
						} catch (_jsonFailure) { /* keep default */ }
						setPhase("idle");
						setError(message);
					}
					// ok → the host answers and restarts; phase stays "restarting".
				} catch (_connectionDropped) {
					// The host may exit before the response flushes — that IS the
					// restart in progress, so keep the restarting state.
					setPhase("restarting");
				}
			};

			const allChecked = rows.length > 0 && selected.size === rows.length;

			return react.createElement("div", { style: sectionStyle },
				react.createElement("div", { style: titleRowStyle },
					react.createElement(primitives.IconArchiveOutline20, { size: 18 }),
					react.createElement("h2", { style: titleStyle }, "归档管理")
				),
				react.createElement("p", { style: introStyle },
					"已归档的会话不会出现在侧边栏，但数据完整保留。选中要恢复的会话后点击「恢复」，将取消归档并自动重启 Web GUI（重启后回到侧边栏原位置）。"
				),
				phase === "restarting" ? react.createElement("div", { style: restartingStyle },
					"正在取消归档并重启服务…浏览器将自动打开。若未自动打开，请稍后手动访问 http://127.0.0.1:3080。"
				) : null,
				error !== null ? react.createElement("div", { style: errorStyle }, error) : null,
				rows.length === 0 ? react.createElement("div", { style: emptyStyle },
					"没有已归档的会话。"
				) : react.createElement(react.Fragment, null,
					react.createElement("div", { style: toolbarStyle },
						react.createElement("label", { style: selectAllStyle },
							react.createElement("input", {
								type: "checkbox",
								checked: allChecked,
								onChange: toggleAll,
								disabled: busy,
								style: checkboxStyle
							}),
							"全选"
						),
						react.createElement("span", { style: countStyle }, `已选 ${selected.size} / ${rows.length}`),
						react.createElement("button", {
							type: "button",
							style: selected.size === 0 || busy ? primaryBtnDisabledStyle : primaryBtnStyle,
							disabled: selected.size === 0 || busy,
							onClick: onRestore
						}, selected.size === 0 ? "恢复" : `恢复所选（${selected.size}）并重启`)
					),
					react.createElement("ul", { style: listStyle },
						rows.map((row) => react.createElement("li", {
							key: row.id,
							style: rowStyle
						},
							react.createElement("label", { style: rowLabelStyle },
								react.createElement("input", {
									type: "checkbox",
									checked: selected.has(row.id),
									onChange: () => toggle(row.id),
									disabled: busy,
									style: checkboxStyle
								}),
								react.createElement("div", { style: rowTextStyle },
									react.createElement("div", { style: rowTitleStyle, title: row.title }, row.title),
									react.createElement("div", { style: rowIdStyle }, row.id)
								)
							)
						))
					)
				)
			);
		}
		//#endregion

		//#region plugin
		/** Services required by the plugin. */
		const inject = ["slots", "sessions", "workspaces"];
		/**
		* Client plugin body: register the 归档管理 section right below the
		* Agent presets entry (order 30) in the settings nav.
		* @param ctx - client root context.
		*/
		function apply(ctx) {
			const restore = async (sessionIds) => {
				const response = await fetch(RESTORE_URL, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ sessionIds })
				});
				if (!response.ok) {
					let message = `恢复请求失败（HTTP ${response.status}）`;
					try {
						const data = await response.json();
						if (data && typeof data.error === "string") message = data.error;
					} catch (_jsonFailure) { /* keep default */ }
					throw new Error(message);
				}
				return response.json();
			};
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "archive-manager",
				order: 30,
				label: () => "归档管理",
				inject: () => ({ restore })
			}, ArchiveManagerSection));
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
