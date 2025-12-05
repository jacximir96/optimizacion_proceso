type RegistroNomina = {
	EMPL_PUESTO: string | null,
	EMPL_EMAIL_LABORAL: string | null
}
type Nomina = RegistroNomina[]
type MAIL_LIST = {
	responsable_srl: string | null,
	director: string | null,
	senior_director: string | null,
	gerente: string | null,
	senior_gerente: string | null,
	operative_director_la: string | null,
	operative_director: string | null,
	operative_director_priority: string | null,
	finance_lead: string | null,
	chief_finance_officer: string | null,
	chief_executive_officer: string | null
}
type HandleForecastResult = {
	aprobador: string | null,
	aprobado?: boolean,
	notificar?: boolean,
	mail_target: string | null
}
class GASTO {
	public static apply_handle_strategy(
		forecast_check: boolean,
		mail: MAIL_LIST,
		monto: number,
		umbral_monto_aprobacion: number,
		is_mailamericas_srl: boolean,
		monto_forecast: number | null,
		sector_id: number
	): HandleForecastResult {
		let aprobado: boolean | undefined = false
		let notificar = false
		
		const strategy_result = forecast_check
			? GASTO.resolve_approval_with_forecast(mail, monto, umbral_monto_aprobacion, is_mailamericas_srl, monto_forecast)
			: GASTO.resolve_approval_without_forecast(mail, monto, umbral_monto_aprobacion, is_mailamericas_srl, sector_id)
		LogPrint(strategy_result)
		
		let aprobador = strategy_result?.aprobador
		let mail_target = strategy_result?.mail_target

		if (forecast_check) {
			LogPrint('Está incluido en el forecast.')
			aprobado = strategy_result?.aprobado
			if (mail_target) notificar = true
			else LogPrint('No se notifica para aprobacion.')
		}
		else {
			LogPrint('No está incluido en el forecast.')
			notificar = true
		}

		if (is_mailamericas_srl) {
			aprobador = mail?.responsable_srl
			mail_target = mail?.responsable_srl
		}

		return { aprobador, aprobado, notificar, mail_target }
	}
	public static resolve_approval_with_forecast(
		mail: MAIL_LIST,
		monto: number,
		umbral_monto_aprobacion: number,
		is_mailamericas_srl: boolean,
		monto_forecast: number | null
	): HandleForecastResult {
		let aprobador: string | null = null
		let mail_target: string | null = null
		let aprobado = false
		const finance_mail = 'financials@mailamericas.com' //'gcriscuolo@mailamericas.com,iperezhuergo@mailamericas.com,sfischer@mailamericas.com,fskorvodovski@mailamericas.com,ialfonso@mailamericas.com'
	
		if (monto_forecast === null) {
			if (is_mailamericas_srl) {
				return { aprobador, aprobado, mail_target: `${mail?.responsable_srl},${finance_mail}` }
			}
			else return { aprobador, aprobado, mail_target: finance_mail }
		}
		const supera_forecast = monto > monto_forecast
		LogPrint(`monto (${monto}) > monto_forecast (${monto_forecast}) = ${supera_forecast}`)
		if (supera_forecast) {
			const diferencia_montos = monto - monto_forecast
			LogPrint(`diferencia_montos = ${diferencia_montos}`)
			if (monto_forecast === null) {
                if (is_mailamericas_srl) return { aprobador, aprobado, mail_target: `${mail?.responsable_srl},${finance_mail}` }
                else return { aprobador, aprobado, mail_target: finance_mail }
            }
			else if (diferencia_montos < umbral_monto_aprobacion) {
				LogPrint(`Supera al forecast y la diferencia entre el monto del gasto y el forecast es menor a ${umbral_monto_aprobacion}`)
				aprobador = mail.finance_lead
				mail_target = `${aprobador},${finance_mail}`
			}
			else {
				LogPrint(`Supera al forecast y la diferencia entre el monto del gasto y el forecast es mayor a ${umbral_monto_aprobacion}`)
				aprobador = mail.chief_finance_officer
				mail_target = finance_mail //sacamos momentaneamente a caro
				//mail_target = `${aprobador},${finance_mail}`
			}
		}
		else {
			LogPrint('Contemplado por el forecast. Sin superar el forecast. Aprobado directamente.')
			aprobado = true
		}
		return { aprobador, aprobado, mail_target }
	}
	public static resolve_approval_without_forecast(
		mail: MAIL_LIST,
		monto: number,
		umbral_monto_aprobacion: number,
		is_mailamericas_srl: boolean,
		sector_id: number
	): HandleForecastResult {
		let aprobador: string | null = null
		let mail_target: string | null = null
		const operaciones = sector_id === 34
        const sistemas = sector_id === 17
		const finance_mail_en_copia = `${mail.finance_lead},iperezhuergo@mailamericas.com,sfischer@mailamericas.com`
	
		if (is_mailamericas_srl) {
			LogPrint(`Enviando correo al responsable de SRL...`)
			aprobador = mail.responsable_srl
			mail_target = aprobador
		}
		else if (monto < (umbral_monto_aprobacion / 2)) {
			LogPrint(`${monto} < ${umbral_monto_aprobacion / 2}`)
			LogPrint(`Enviando correo al director de area o en su defecto gerencia...`)
			if (operaciones) {
				LogPrint(`operaciones = ${operaciones}`)
				aprobador = mail.operative_director_priority
				mail_target = aprobador
				LogPrint(aprobador)
			}
            else if (sistemas) {
				LogPrint(`sistemas = ${sistemas}`)
				aprobador = mail.senior_director
				mail_target = aprobador
				LogPrint(aprobador)
			}
			else {
				aprobador = mail.director || mail.senior_gerente || mail.gerente
				mail_target = aprobador
				LogPrint(aprobador)
			}
		}
		else if (monto < umbral_monto_aprobacion) {
			LogPrint(`${monto} < ${umbral_monto_aprobacion}`)
			LogPrint(`Enviando correo al director senior del area o en su defecto el CEO...`)
			aprobador = mail.senior_director || mail.chief_executive_officer
			mail_target = `${aprobador},${finance_mail_en_copia}`
		}
		else if (monto > umbral_monto_aprobacion) {
			LogPrint(`${monto} > ${umbral_monto_aprobacion}`)
			LogPrint(`Enviando correo al CFO...`)
			aprobador = mail.chief_finance_officer
			//mail_target = `${aprobador},${finance_mail_en_copia}`
			mail_target = finance_mail_en_copia //sacamos momentaneamente a caro
		}
	
		return { aprobador, mail_target }
	}
	public static get_user_mail(user_list: Nomina, puesto: string): string | null {
		const selected_user = user_list.find(user =>
			GASTO.normalize(user.EMPL_PUESTO) === GASTO.normalize(puesto)
		)
		return selected_user?.EMPL_EMAIL_LABORAL ?? null
	}
	private static normalize(texto: string | null | undefined): string {
		if (!texto) return ''
		return texto
					.toLowerCase() // Convertir todo a minúsculas
					.replace(/\s+/g, '_') // Reemplazar espacios con guiones bajos
					.normalize('NFD') // Normalizar los acentos
					.replace(/[\u0300-\u036f]/g, '') // Eliminar los acentos
					.replace(/[^\w\s]/gi, '') // Eliminar caracteres especiales
	}
	public static format_entity_name(name: string): string {
		return name.toLowerCase().split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
	}
}