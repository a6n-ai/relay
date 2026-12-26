/** Code in two greys: what you type or read back is bright, and the syntax around it steps back. */
const theme = (type, bright, dim, background) => ({
	name: `relay-${type}`,
	type,
	colors: { 'editor.background': background, 'editor.foreground': dim },
	tokenColors: [
		{ settings: { foreground: dim, background } },
		{
			scope: ['string', 'constant', 'entity.name.function', 'entity.name.command', 'support.function'],
			settings: { foreground: bright },
		},
		{
			scope: ['support.type.property-name', 'punctuation', 'constant.character.escape', 'comment'],
			settings: { foreground: dim },
		},
	],
});

export const codeThemes = [
	theme('dark', '#ededed', '#a1a1a1', '#111111'),
	theme('light', '#171717', '#666666', '#ffffff'),
];
