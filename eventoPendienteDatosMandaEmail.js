runScript(current)

function runScript(current) {
	complete_basic_data(current)
	
	let usuario_solicitante = GetInstances('EMPLEADO', `EMPL_USUARIO = ${current.USUARIO_SOLICITANTE}`).shift()
	
	if (!usuario_solicitante) LogPrint('!- No se encontró el empleado.')
	
	const { aprobado, aprobador } = handle_approval_logic()
		
	LogPrint(`Gasto aprobado = ${aprobado}`)
	LogPrint(`Aprobador = ${aprobador}`)

	current.RESPONSABLE_APROBAR = get_responsable(aprobado, aprobador, usuario_solicitante)
	SaveInstanceNoFireEvents(current, true)

	envia_mail_lider_directo(usuario_solicitante)// Actualizado ya no envia al lider directo .
	
	if (aprobado) change_state_aprobado()
	else {
        LogPrint('No pasa a aprobado.')
        current.STOP_EDIT_CHECK = true
        SaveInstanceNoFireEvents(current, true)
    }
}
function complete_basic_data(current) {
	LogPrint('')
	LogPrint('~~~~')
	LogPrint('Completando datos...')

	current.FECHA_DE_SOLICITUD = current.AUDI_FECHA_ALTA
	LogPrint(`Fecha de solicitud: ${current.FECHA_DE_SOLICITUD}`)

	current.USUARIO_SOLICITANTE ??= get_solicitante(current.AUDI_USUA_ALTA)
	LogPrint(`Usuario solicitante: ${current.USUARIO_SOLICITANTE}`)
	
	current.COTIZACION_USD = get_cotizacion(current.MONE_ID_MONE)
	LogPrint(`Cotización: ${current.COTIZACION_USD}`)
	
	//current.DATOS_BANCARIOS ??= get_datos_bancarios(current.CONCEPTO, current.CLIE_ID_PROV, current.SECT_ID_SECT)
	//LogPrint(`Datos bancarios: ${current.DATOS_BANCARIOS}`)
	
	SaveInstanceNoFireEvents(current, true)
	
	LogPrint('Datos basicos completos.')
	LogPrint('~~~~')
	LogPrint('')
}
function get_solicitante(login_usuario_alta) {
	LogPrint(`Usuario alta: ${login_usuario_alta}`)
	return GetUserByLogin(login_usuario_alta).id
}
function get_cotizacion(moneda_id) {
	const mone_symbol = ExecuteSQL(`SELECT MONE_NOMBRE FROM ENT_MONEDA WHERE MONE_ID = ${moneda_id}`).shift()?.MONE_NOMBRE
	return IsTestContext() ? 1 : FACTURA.FetchOpenExchange(mone_symbol)
}

//function get_datos_bancarios(concepto, provider_id, sector_id) {
//	LogPrint('!- El usuario no completó los datos bancarios. Se completará con los datos del último gasto del mismo tipo.')
//	const datos_bancarios_anteriores = ExecuteSQL(`SELECT TOP 1 GAST_DATOS_BANCARIOS FROM ENT_GASTO WHERE GAST_CONCEPTO = '${concepto}' AND CLIE_ID_PROV = ${provider_id} AND SECT_ID_SECT = ${sector_id}`).shift()?.GAST_DATOS_BANCARIOS
//	return datos_bancarios_anteriores
//}

function handle_approval_logic() {
	let aprobado = false
	let aprobador
	const forecast_check = Boolean(current.FORECAST)
	const mailamericas_srl = is_mailamericas_srl(current.CLIE_ID_PROV)
	const fallback_email = 'financials@mailamericas.com'
	const monto = current.MONTO_ORIGINAL / current.COTIZACION_USD // no funciona solo poner current.MONTO_USD porque la formula no llega a completar a tiempo
	const umbral_monto_aprobacion = 10000

	LogPrint(`monto usd = ${monto}`)
	LogPrint(`mailamericas_srl = ${mailamericas_srl}`)

	const mail = get_mails_list()
	LogPrint(mail)

	if (!forecast_check && mailamericas_srl) {
		aprobador = mail?.responsable_srl || fallback_email
		notifica_gasto_pendiente_aprobacion(aprobador)
	}
	else {
		let forecast
		if (forecast_check) {
			forecast = get_forecast(current.id)
			if (forecast) {
				LogPrint(`Asignando Forecast al Gasto...`)
				current.FORE_ID_FORE = forecast?.FORE_ID
				SaveInstanceNoFireEvents(current, true)
				LogPrint(`Guardado Forecast ID = ${current.FORE_ID_FORE}`)
			}
			else LogPrint('!- No se encontró forecast para este gasto. Se requiere revisión manual.')
		}
		const monto_forecast = forecast?.FORE_MONTO_RESTANTE
		const sector_id = current.SECT_ID_SECT
		
		const strategy_result = GASTO.apply_handle_strategy(forecast_check, mail, monto, umbral_monto_aprobacion, mailamericas_srl, monto_forecast, sector_id)
		
		aprobador = strategy_result?.aprobador

		if (forecast_check) aprobado = strategy_result?.aprobado
		
		if (strategy_result.notificar) notifica_gasto_pendiente_aprobacion(strategy_result.mail_target)
	}

	return { aprobado, aprobador }
}
function get_forecast(GAST_ID) {
	const forecast = ExecuteSQL(`SELECT TOP 1 F.FORE_ID, F.FORE_MONTO_RESTANTE FROM VF_ENT_FORECAST F INNER JOIN VF_ENT_GASTO G ON F.SECT_ID_SECT = G.SECT_ID_SECT AND F.CLIE_ID_PROV = G.CLIE_ID_PROV WHERE YEAR(F.FORE_PERIODO) = YEAR(G.GAST_MES_DE_SERVICIO) AND MONTH(F.FORE_PERIODO) = MONTH(G.GAST_MES_DE_SERVICIO) AND G.GAST_ID = ${GAST_ID} AND F.DESC_ESTADO <> 'Cerrado'`).shift()
	LogPrint('forecast:')
	LogPrint(forecast)
	return forecast
}
function get_mails_list() {
	const empleados = {
		director_senior: get_empleado(current.SECT_ID_SECT, 12),
		director_area: get_empleado(current.SECT_ID_SECT, 7),
		gerente_sr: get_empleado(current.SECT_ID_SECT, 11),
		gerente_area: get_empleado(current.SECT_ID_SECT, 6),
		responsable_srl: get_empleado(4, 4, 2), // SECT=4, CATE=4, SUCU=2
		tridente: get_empleados_por_puesto([
			'Director de Desarrollo de Red',
			'Director de Operaciones',
			'Director de Líneas Aéreas'
		]),
		allowed: get_empleados_por_puesto([
			'CEO',
			'Director Senior de Administración y Finanzas',
			'Finance Lead',
		])
	}
	return {
		responsable_srl: empleados.responsable_srl,
		director: empleados.director_area,
		senior_director: empleados.director_senior,
		gerente: empleados.gerente_area,
		senior_gerente: empleados.gerente_sr,
		operative_director_la: GASTO.get_user_mail(empleados.tridente, 'Director de Líneas Aéreas'),
		operative_director: GASTO.get_user_mail(empleados.tridente, 'Director de Operaciones'),
		operative_director_priority: GASTO.get_user_mail(empleados.tridente, 'Director de Desarrollo de Red'),
		finance_lead: GASTO.get_user_mail(empleados.allowed, 'Finance Lead'),
		chief_finance_officer: GASTO.get_user_mail(empleados.allowed, 'Director Senior de Administración y Finanzas'),
		chief_executive_officer: GASTO.get_user_mail(empleados.allowed, 'CEO')
	}
}
function get_empleado(sect_id, cate_id, sucu_id) {
	const where = [
		sect_id ? `SECT_ID_SECT = ${sect_id}` : null,
		cate_id ? `CATE_ID_CATE = ${cate_id}` : null,
		sucu_id ? `SUCU_ID_SUCU = ${sucu_id}` : null,
		"EMPL_EMAIL_LABORAL IS NOT NULL AND DESC_ESTADO <> 'Baja'"
	].filter(Boolean).join(" AND ")
	return ExecuteSQL(`SELECT EMPL_EMAIL_LABORAL FROM VF_ENT_EMPLEADO WHERE ${where}`).shift()?.EMPL_EMAIL_LABORAL
}
function get_empleados_por_puesto(puestos) {
	const in_clause = puestos.map(p => `'${p}'`).join(',')
	return ExecuteSQL(`SELECT EMPL_PUESTO, EMPL_EMAIL_LABORAL FROM VF_ENT_EMPLEADO WHERE EMPL_PUESTO IN (${in_clause}) AND EMPL_EMAIL_LABORAL IS NOT NULL AND DESC_ESTADO <> 'Baja'`)
}
function is_mailamericas_srl(provider_id) {
	const srl_sucursal_id = 2
	const sucursal_proveedor_info = ExecuteSQL(`SELECT TOP 1 SU_P_ID FROM VF_ENT_SUCURSAL___PROVEEDOR WHERE CLIE_ID_CLIE = ${provider_id} AND SUCU_ID_SUCU = ${srl_sucursal_id} AND SU_P_ACTIVO IS NOT NULL`).shift()
	return Boolean(sucursal_proveedor_info?.SU_P_ID)
}
function notifica_nuevo_gasto(mail) {
	const get_default_user_name = () => GetUser(current.USUARIO_SOLICITANTE)?.name || GetUserByLogin(current.AUDI_USUA_ALTA)?.name
	const user_name = get_default_user_name()
	const subject = `cargado`
	const message = `cargado por ${user_name}`
	envia_mail(mail, subject, message)
}
function notifica_gasto_pendiente_aprobacion(mail) {
	const subject = 'pendiente de aprobación'
	const message = 'pendiente de aprobación'
	envia_mail(mail, subject, message)
}
function envia_mail(mail_adress, subject, message) {
	LogPrint('')
	LogPrint('~ ~ ~ ~')
	LogPrint('~ Comienza el envío de mail ~')
	LogPrint(`Mail recibido: ${mail_adress}`)
	const user_mail = GetUser(current.USUARIO_SOLICITANTE)?.mail
	LogPrint(`Mail del usuario solicitante: ${user_mail}`)
	const get_default_mail = (user_mail) => ExecuteSQL(
		`SELECT EMPL_EMAIL_LABORAL FROM VF_ENT_EMPLEADO WHERE EMPL_ID IN (SELECT EMPL_ID_EM3 FROM VF_ENT_EMPLEADO WHERE EMPL_EMAIL_LABORAL='${user_mail}')`
	).shift()?.EMPL_EMAIL_LABORAL
	mail_adress ??= get_default_mail(user_mail) || user_mail || current.AUDI_USUA_ALTA
	LogPrint(`Mandando mail a ${mail_adress}...`)

	const entity_name = GASTO.format_entity_name(current.entityName)

    const proveedor_nombre = current.CLIE_ID_PROV ? ExecuteSQL(`SELECT CLIE_NOMBRE FROM ENT_CLIENTE WHERE CLIE_ID = ${current.CLIE_ID_PROV}`).shift()?.CLIE_NOMBRE : 'no asignado'
	const moneda_nombre = ExecuteSQL(`SELECT MONE_NOMBRE FROM ENT_MONEDA WHERE MONE_ID = ${current.MONE_ID_MONE}`).shift()?.MONE_NOMBRE
	
	const template_subject = `Nuevo ${entity_name} ${subject}`
	const template_message = `
Hola estimado!<br>
Éste es un aviso automático por un nuevo ${entity_name} ${message}.<br>
Proveedor: ${proveedor_nombre};<br>
Monto: ${current.MONTO_ORIGINAL} ${moneda_nombre}.<br>
<a href=https://me.yiqi.com.ar/view/${current.entityName}?schemaId=37#/${current.id}> Click aquí para visualizarlo </a>
`

	MAIL_Y.new_mail({
		remitente: 'alerta@mailamericas.com',
		destinatario: mail_adress,
		asunto: template_subject,
		cuerpo: template_message,
	})
	LogPrint('~ Finaliza el envío de mail ~')
	LogPrint('~ ~ ~ ~')
	LogPrint('')
}

function get_responsable(aprobado, aprobador, usuario_solicitante) {
	let empleado_instance,responsable_nombre,responsable
	if (aprobador) {
		empleado_instance = ExecuteSQL(`SELECT EMPL_NOMBRE_COMPLETO, EMPL_USUARIO FROM VF_ENT_EMPLEADO WHERE EMPL_EMAIL_LABORAL = '${aprobador}'`).shift()
		responsable_nombre = empleado_instance?.EMPL_NOMBRE_COMPLETO
		responsable = empleado_instance?.EMPL_USUARIO
	}
	else if (!aprobador && !aprobado) {
		empleado_instance = ExecuteSQL(`SELECT EMPL_NOMBRE_COMPLETO, EMPL_USUARIO FROM VF_ENT_EMPLEADO WHERE EMPL_ID = ${usuario_solicitante?.EMPL_ID_EM3}`).shift()
		responsable_nombre = empleado_instance?.EMPL_NOMBRE_COMPLETO
		responsable = empleado_instance?.EMPL_USUARIO
	}
	else LogPrint('No hay RESPONSABLE_APROBAR.')

	LogPrint(`RESPONSABLE_APROBAR = ${responsable_nombre}`)
	return responsable
}
function envia_mail_lider_directo(usuario_solicitante) {
	const finance_mail = 'financials@mailamericas.com'
	
	if (usuario_solicitante) {
		LogPrint(`El usuario solicitante es ${usuario_solicitante.NOMBRE_COMPLETO}.`)
		//const email_lider_directo = ExecuteSQL(`SELECT EMPL_EMAIL_LABORAL FROM VF_ENT_EMPLEADO WHERE EMPL_ID = ${usuario_solicitante.EMPL_ID_EM2}`).shift()?.EMPL_EMAIL_LABORAL
		//LogPrint(`Enviando aviso al mail de su lider directo: ${email_lider_directo}`)
		notifica_nuevo_gasto(`${finance_mail}`)
	}
	else {
		const user_mail = GetUser(current.USUARIO_SOLICITANTE)?.mail || current.AUDI_USUA_ALTA
		notifica_nuevo_gasto(`${user_mail},${finance_mail}`)
	}
}
function change_state_aprobado() {
	LogPrint("Cambiando el estado a 'Aprobado'")
	try {
		ChangeState(current, 'Aprobado')
	}
	catch (error) {
		const exception = error?.hostException ? error?.hostException?.InnerException?.Message : error
		LogPrint(exception)
        current.STOP_EDIT_CHECK = true
        SaveInstanceNoFireEvents(current, true)
	}
}