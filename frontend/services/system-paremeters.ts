// The POS settings editor's parameters. Other system_parameters IDs in use, edited elsewhere:
//   3 = the sales plan's pull on the forecasts (core/sales-plan.ts SALES_PLAN_PULL_PARAMETER_ID).
export const systemParameters = [
	{
		id: 1,
		name: "Separar proceso de venta",
		type: "multiselect",
		options: [
			{ id: 1, name: "Cobro" },
			{ id: 2, name: "Entrega de Producto" },
		]
	},
	{
		id: 2,
		name: "Permitir cobro parcial.",
		type: "checkbox",
	},
]
