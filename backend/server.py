from fastapi import FastAPI, APIRouter, HTTPException, Header
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
import gspread
from oauth2client.service_account import ServiceAccountCredentials
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type
import asyncio
from datetime import datetime
import httpx

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Google Sheets setup
scope = ['https://spreadsheets.google.com/feeds', 'https://www.googleapis.com/auth/drive']
creds = ServiceAccountCredentials.from_json_keyfile_name(ROOT_DIR / 'google_credentials.json', scope)
gc = gspread.authorize(creds)

# In-memory TTL cache for parsed persons per location. Google Sheets allows only
# ~60 read requests/minute per service account, shared across ALL app users, so
# repeated list/map/refresh views (and concurrent field users) would exhaust the
# quota. This cache serves reads from memory for a short window and is
# invalidated whenever a write happens for that location.
import time as _time
_persons_cache = {}  # location_name -> (timestamp, List[PersonData])
PERSONS_CACHE_TTL = 45  # seconds

def _persons_cache_get(location_name):
    entry = _persons_cache.get(location_name)
    if entry and (_time.time() - entry[0]) < PERSONS_CACHE_TTL:
        return entry[1]
    return None

def _persons_cache_set(location_name, data):
    _persons_cache[location_name] = (_time.time(), data)

def _persons_cache_invalidate(location_name):
    _persons_cache.pop(location_name, None)

# Super admin emails (can manage other users)
SUPER_ADMIN_EMAILS = ['lior.duek15@gmail.com', 'mitzvatankargentina@gmail.com']

# Location to Sheet ID mapping - 225 locations across Argentina
LOCATIONS = {
    "9 de Julio, Bs As": "15c1XIAlj7qXs278uFYPnaQ_Dt88H_KXmb7E-4o973Tw",
    "Aguilares, Tucuman": "1GSsPcY2bbvCfbwWKM63SWBDRlgYUgYzEcsYhpEe3wSc",
    "Alberdi, Tucuman": "1vRnRBYs2Scy-0Ofu3PxCqGfOcgnx1NBiUeIVB6ulpis",
    "Alcaraz, Entre Ríos": "1aMA4GlnqU5ad_k6iDvdfsclWLH490K8jxv435aG_Zks",
    "Alem, Misiones": "1fZXmdXvell_E4uswAVTLMUhRSdLmCV2xK_tkjU5Ez40",
    "Allen, Río Negro": "10Y9BH4NVlHS-WZP3eRAY0VR2fZRZnuwsdtjigFwugDU",
    "Alpachiri, La Pampa": "1L3VrGspcTU7Ep4oHyEb9B0cPOqf7Y6mV6O4pPxeXin0",
    "Alta Gracia, Cordoba": "1ktHTIkO4IJSCapeW7xxjgvS23WhSDAdrcZmTxpo27yw",
    "Arteaga, Santa Fe": "1kYaoZCpI5zuV6AlMsHhSTQxUSCueOGIIKqIN30zA90k",
    "Ayacucho, Bs As": "1zSak9cMNiI36Tmi8Ku_GY3Bu5unFwG3zAB5NTBvvoqA",
    "Azul, Bs As": "11Di-Qf5AKlYGJFlpHgt_ZAvz19AYNcyRo1qjWskrN4g",
    "Bahia Blanca, Bs As": "1w7_o4nLBvc4NE9nfwVf50nhfCWkl9HudOaU62HkAHfo",
    "Bahía San Blas, Bs As": "16ngCa9tYGStxQXtpTSg9vv_6g8Fhxj1u0p775VQxfJY",
    "Bariloche, Río Negro": "1B29iOZxDPppJaQstOJPKMmeYvevV6ZZs_GyuAzFLWqs",
    "Barreal S juan": "1jnlfpBj_KhKe1GsUY_5_qFuAUvvLP5ZrR75B0qSrwhc",
    "Basavilbaso, Entre Rios": "1PdSDPNRx5l0KfNgmIEyDUmi6dOr7nRPiUY5tsFAQ6_A",
    "Bella Vista, Corrientes": "1tS97AJMbU3_TLX6-arSdIhZ2e4kVvjBpYO7BQ2-DtQA",
    "Benito Juarez, Bs As": "13lyQ2QZosOaEy4uoqmh6nLdhTYQDOgfR380Iao50ggY",
    "Bernasconi, La Pampa": "15OAmU3xn7MMeiXdb5eLdj3HhoTnvOK3NNua7e_DuFXI",
    "Bovril, Entre Ríos": "1INhQcrGti7rNKsD06mxjbycTSMmA1FPKD883kYqcpAc",
    "Caleta Córdova, Chubut": "1yXGYtQ85KKevA6VV5m1gh0l3Msm2YJSZrLsJ6ErM9fo",
    "Campana, Bs As": "1MBq66bYSL9mc0FCAVymTsD9mQHiVPnc6gQQD8BVuU-w",
    "Capilla del Monte, Cordoba": "17sF0Yo8uNFmzi7b9xVEwXHtFzSLqgEE7ud9bzZ3srsE",
    "Carhué, Bs As": "1Rt9qXurtkxJvaY-711aJl9EnKTkqfvQh62Vb9_Akf1E",
    "Carilo, Bs As": "1Tzy3E9McbUjVhk-nHzs4xAEUz9nOQLrIE4obW2XV0F4",
    "Carlos Casares, Bs As": "1V97HOWXV9djrtKfiHRag4r5FHXhzTcUoszvMBi6YaX0",
    "Carmen de Patagones, Bs As": "10gRM1fXpl6MzXjqhpCsoGkcx6Ru3J_OccAtX4iwKKso",
    "Carpintería, San Luis": "1NjtbWBvtH90aKD-zD7enb7lBri8ajm95oqp4VOHtKds",
    "Casilda, Santa Fe": "1JmVKcxybhbkxBbGelSFvIU1LcMByN_ewklx1taNKm9g",
    "Castelli, Bs As": "14WybsAjMd3Hf_LtrytQA4qz-WmkSJPTpTFYXtofql_U",
    "Catriel, Río Negro": "1pgiTbvAmq7DJYecXcOS6D7ezVGmlnp2UoU7hMAjyH5s",
    "Caucete, San Juan": "1V7IOqkIsobbK-MQxcAYaPBoU2LBVfevg_yQ5xqaFDug",
    "Ceres, Santa Fe": "1ZeHAQn333VxCUeURTcYFOw_ympXhh9KyMWELcDAH-To",
    "Chajari, Entre rios": "1QPFbbHQDLfDJa6LgX0JGwp3YNQ1cNYzsQDTROvmY0Bo",
    "Charata, Chaco": "1-VsILVqtWo5Wj5nN9Kocuvah0uq3nvEuzPWql3FrGEg",
    "Chascomús, Bs As": "1G-4XL3zuXnSC3G53ryA0jqzDb1bYFqHv8gRP6D2yfCs",
    "Chimpay, Río Negro": "1Pjdfw_2OtgT5IhhmvlIQ8nAxwy0nYd3NDO0UQb9U6E4",
    "Choele Choel, Río Negro": "1vfz3_cOC0_afkjUuFcPFG6QDuMLdNhRcYbm5eHcjaKg",
    "Chos Malal, Neuquén": "1O1O6V1kzYVa-hxhTBAfPGDD3G7BoIUSKfWId5-RTLFI",
    "Cipolletti, Río Negro": "1FAlFK0i-RjwlU1sjxmbYq1MCUxNbqafgGfE2_orZ8y4",
    "Clorinda, formosa": "14bYaWKbXqRMBB4cT4Ian56zeDM1f0eLSRkTz-UmyB5Y",
    "Colon, entre rios": "1exhoMrng6AkWitxtRdNKupp5wIFCV52_B6vgEpFbhHQ",
    "Colonia Avigdor, Entre Ríos": "1Lb_rf92OnA0snY9WV-TJYV7SR7WMmXvL1n1mBuvzEYg",
    "Comodoro Rivadavia, Chubut": "12VQrYbsAOjdPw18aPYYvibvz2Ipr7u-VNCwf62YN5CE",
    "Concepción del Uruguay, Entre Rios": "15QE3x-EeEeZwBlrHjxpQEYoJsAPPSxJ53TzqlaMkGv4",
    "Concepción, Tucuman": "1uNV-8XscqroLL_yyy3xAB4z9mwVZQsM795ks905TEGY",
    "Concordia, Entre Ríos": "1IZ0xs67CKqEIDnDnG0AHom8FLs8BbYw5EUeo0i4zr0A",
    "Coronel Dorrego, Bs As": "1m7ZDNW7Qj0X614TYSNovCfZ4v81VlMBFzvAXn2iGqWM",
    "Coronel Pringles, Bs As": "1ixh-_AUjgaeTnL35DRkumz2Z1NzLnPhKsQfkZ1zCg14",
    "Coronel Suarez, Bs As": "1xeugFmRsFIKVxjOoafojPxpyqQILGjNd4uhV7fTlVOo",
    "Corrientes, Corrientes": "1dQ5emygShCWA-tOVHRm73rNl4C74-1In1ekRINTpRqE",
    "Cosquín, Córdoba": "15VW56WJ4DXasXpn8-pnfK4s0z08BNP6J8CYApmwcAVc",
    "Cruz del Eje, Córdoba": "1G2MK_0a2np5K-wXX5o7I-4DRTXuUfL3TmX12kDKTU-w",
    "Curupaytí, Santa Fe": "1lUYsSTQehHT62uR70faIYynMPv6JIbcoJjzsxjqEDig",
    "Curuzú Cuatiá, Corrientes": "1OGfnPn8z7iMyAHvH5N_afx8IQTifDl3n1nivdBwBK0k",
    "Dolores, Bs As": "1Dr3obUOrPpLSGeyewdm_IH7tCgFx7HhZzBTzRtwTt9g",
    "Eduardo Castex, La Pampa": "1T0REOtv3M-XHXne8alhFa39YPs1ReeZVyqYFTeKFNAo",
    "El Bolson, Río Negro": "1aNxOZ8OLv-hu7ptt1qvzpVOLJgMb-mNCtXk23GGWmpY",
    "El Calafate, Santa Cruz": "18q5X18EtycxZjLuLiPMqWhBCmUhRLz89-MmVdoSH984",
    "El Colorado, Formosa": "1oZ7Vouc5J1wLLLftoCsZ5XNrm7B6ImEErXadr0L_XTg",
    "Eldorado, Misiones": "1gbaA9H8SBbBIiDp9WKEdHp0TveS144QvCGauKinYu_E",
    "Esquel, Chubut": "1eGtMWLfwLcqpa0w0dp44DM_F1646-z9IRE8wtCTv9So",
    "Federación, Entre Rios": "1AJDuJCoXyG4eyps1_fkyjX-VxNZq3b9SccH-1cZ4XBk",
    "Fernandez Oro, Río Negro": "1Xw5aRg2VPYtKLZ1F0KJTWzKz3uvUGzTx3OY_0JSy6ok",
    "Formosa, Formosa": "1HEeNx5NgfMXdS9kQIEFBJhCunEdn7VZa-v1bWqsFv3M",
    "General Mosconi, Salta": "1tkbFBwX_wIdQHwBUwEU9G7QDWQFklpNXhe_PhYFe8GM",
    "General Roca, Río Negro": "1PGuEYx7spX7vgZgRySlGAHlnuAKr_LgsTkP2CKqM61U",
    "Goya, Corrientes": "1xxUU1xPM7YpF5hmaveHV-1wE6VBD7QesWOKlBxNKsNc",
    "Gral Alvear, Mendoza": "1tCKc6Y9tKMZi8l9AXdfsWjU_fkX_kPmHWRY0RuiP-I0",
    "Gral. Campos, Entre Ríos": "1VotBGxSS2a2NTzx9e0KKHVV2XoYNJGAZNXCtZs4TKnI",
    "Gral. Campos, La Pampa": "1sTO19wwJuArGMOwiyUmXlYeNxDSpQsE_FHxiKOaGf3I",
    "Gral. Pico, La Pampa": "1I3SUKt97thBM96t38y9b6jUp4gMErHnaa1iFFE4g62I",
    "Gral. San Martín, La Pampa": "1zCILis4Z7k10xcFdtwlIvFviOA6nfK1yY-0_PjQwi2w",
    "Gualeguay, Entre Ríos": "1z8xYYYfXn8fmykXFUWzblIuOXPyDJdpfLv3KjbasUeE",
    "Gualeguaychú, Entre Ríos": "1RpOmrpERYGXJNZ2LMJMxogSm3-bhANXVylzm8e92leA",
    "Guatraché, La Pampa": "1-ZsOfxpn82tNEQvDYCtqQ_mlwMwl2OQGmw_lOUyKV5U",
    "Hasenkamp, Entre Ríos": "1hC2l-v6geg3f1CEnWI2QN9xDMmCGh-CQbUbnqWV_kDo",
    "Humberto Primo, Santa Fe": "1bpwdGgmKKjfPaP3kKRBbp0cDN2sZnRvFEzIcPqBGF3s",
    "Icaño, Santiago del Estero": "189HZgFZElsxc6RqwUpCsY5t3YEKUxg6sfzEYhZ2nCwU",
    "Ingeniero Sajaroff, Entre Ríos": "1-orWih3q9y7iSguxfr5ftrbLdHJRrlNmUkpKjAJ6IZc",
    "Jardín America, Misiones": "11qd3deKnwoVMnyoqgzHHM_RMXEOrq7sxAgZxelBanic",
    "Jaureguí, Bs As": "1qb2FydPV8b_tXwCruBjmoSps3cHYUApmWMBgLxEbsPA",
    "Jesus Maria, Cordoba": "1Oy_vzdmvdhR1vRrC_NdQIJYowRmlsUetFjKoxaRU_CE",
    "Juan Madariaga, Bs. As.": "1AImGlDwlq_WwQD-Z3c8U3Ik5C7muK0Uqpj-7oj06ejs",
    "Junín de los Andes, Neuquén": "1KQ4DU1gqXuOi3JSp5vJlpe5nuAGBItXtYFWjaepTi2w",
    "Junín, Bs As": "1SSeOhURNa3hfMzmmfjK7jkvMbV6Q8gqQ_zqV2yjk-BI",
    "La Banda, Santiago del Estero": "11IKO1johIS3ofnqXxVgJONxQnOPfz8v5wm95dNl41_0",
    "La Carlota, Córdoba": "1hufXSyrTLr9NBlXRnCPLdE9xFs8IqFCsCM-euncgTe4",
    "La Cumbre, Cordoba": "16vMuxnu9flg4CCguuEdqsdevnAXyK3ZXvD2Y9JQFLqs",
    "La Falda, Cordoba": "1pneAR8Yo6yA8tVRbOjoZYJPVEIUOJObi5OUDu2CKpiU",
    "La Niña, Bs. As.": "15XIHjKds2qZThkJ5cr2JvvSQY4Ukvw07IcDRb0vUTmQ",
    "La Rioja, La Rioja": "14g8WAUZMxQMmkwSUbf3U06FF7IZQ1qFpIMMAF4jpZpo",
    "Lago Puelo, Chubut": "1ad5YeLDFyI4BtOz6KbAgSKIqE9InhEE5uQlTwEMtwLM",
    "Laprida, Bs As": "16SNrsClEVOVWuCDH2Lc__EowSSNYewDWamCG53M_wlw",
    "Las Grutas, Río Negro": "1xZAUaJ4FiK0LAywKP9N00MSDurLt98ie6BIwHusO_-E",
    "Las Palmeras, Santa Fe": "1flcKO1u8Ni9KuPByzWdVvtodRAKjaVEYjEH-n7OAgy0",
    "Ledesma, Jujuy": "16RFF5lDdqRoCsNT_fP-CNSyNOEMrJtcQrw6XMxAgT0k",
    "Lehmann, Santa Fe": "13-Bmns40osMTCiK_JNodcE3g1qMQ-Z0ibCYQZoZS8Yg",
    "Lincoln, Bs As": "1bM3C0z-ACa3zVPrBYOebxseWR-cjKOkxaftRGLxo2rk",
    "Lobería, Bs As": "1R-jjiut2eR4ulLsOX4SmOAhVKAqwkWlldEuRhr4Y0tg",
    "Los Acantilados, Bs As": "1-e5cmohnjCO65muDScSjfD1cS3uiho7UE2O7jtuE0wE",
    "Macachin, La Pampa": "16HW_tNAGYQ1ZPVYdmE80dzsSrTzQ-GuASfOBuIyqmoQ",
    "Malargüe, Mendoza": "11FY41saMd-WcS-EwQzcVgxXCrzG9GVwTvtvrvYO4bgY",
    "Mar de Ajo, Bs As": "1XDJrOc05t3lYazHEgTByOpODREEJ5epeYnlIpP9L6YI",
    "Mar del Plata, Bs As": "14ZrOImcDLhQvzHqtXVeW-6dbCC0ahXh5UFwkjE4rF9Y",
    "María Grande, Entre Ríos": "1EiKKQS95wn84hGfFf8YomUdj4A2kvwig7WL7pLpt-wU",
    "Medanos, Bs As": "1PHkRTSaerAqka6T0fos__hcninjjtTS3qBjDakQr6AM",
    "Mercedes, Bs As": "1AyVIqV80cHXyez7j1sFEXV97kurE1j61FxTiVXv-z1Y",
    "Mercedes, Corrientes": "18gJC5gCQyWmIeooG-z4xEkO9Ztua46sjGARilju-FA0",
    "Merlo, San Luis": "1vC5xrrDcBRzGKZ28NflsH5Rl4GZ1pd53eaXV-mRJ0rI",
    "Metán, Salta": "1thI6vfkSd7OPVUrWJ8BkTy0N-PnGCvmqBdMmlyMLTGU",
    "Mina Clavero, Cordoba": "1z_nzhIXg6qG01aWZMo9oZnXIrTHkxaCoqLyOsDO4Jjs",
    "Miramar, Bs As": "1myr7KpQXOPAUtJ9HJgtj4SGBFqgdLyGL3dLtDcmdRX0",
    "Moctezuma, Bs As": "1cW2OPfv5pAFj5PuLs6U4HlL1UXkBtX2rtwTYlO05Lug",
    "Moises Ville, Santa Fe": "1y4RF2_YuzRAcutJH9Q0NUrimkO-UYaVX0uZU3NOxvp8",
    "Monte Hermoso, Bs As": "1dA_j_AM2iq8epmDv7mSCeoYgK5DwfHVQ65JeQe8xcNI",
    "Monteros, Tucuman": "1SCmnkt4B7zPZEPhueA7MscQ1lFII7AFxR1nPboss-Os",
    "Necochea, Bs As": "1LrLp2IFX1R5laeEHdeMVmzdCnT0NxQnQHP8WmL2Den0",
    "Neuquén, Neuquén": "1mSN1teiPgKuum5uiQD0Xq-00xNc3fzkG3eK5FEFcwbA",
    "Nogoyá, Entre Ríos": "1kM52lWRbgiib4Lbp1zQCsMEOPuJx7Pn_sZwAEXgBOZI",
    "Oberá, Misiones": "1UpjuhOjyZGtPE7TceeXXQBH9FkEB9Bkhs5Mq_II2GWo",
    "Olavarría, Bs As": "1Qm1nEZQ8S2xT8zkpHvfzIkCGTpraXy7CGBwaniCZ_G0",
    "Palacios, Santa Fe": "19Ml3b2UZspBCNFr2Y18-NTOaMZeEH_wHyZzkaEWZhOg",
    "Paraná, Entre Ríos": "19ZD4Wc59inW-E8CQHLS1LBW0nAn7xQ0aahiRvUZB7RI",
    "Paso de los Libres, Corrientes": "1EqkxMkQW02Z7DL_1qJK2SSYek9_CEz4-y43GfAE7QMI",
    "Pedernal, Entre Ríos": "1copglLUhykTR7hZWX4Fk46ZPECZYdC0XKWw6i6Tlhrg",
    "Pedro Luro, Bs As": "1Xdg9MDMPRxcMR-gns1fl0q8ftnOeVmSu1YFEDC8QFmw",
    "Pehuajó, Bs As": "1D24p5ROOxcrMpAIMT50opTms9OhkGIdEpKSt-OEi3qk",
    "Pergamino, Bs As": "1aoenu4WeUlsM5Q8_SNDt8ogad5X-dLrCKuOMqvd9PUo",
    "Pigüé, Bs As": "1dR3BB6gfIFbDgpzd8TapNBTj7_ZKYQwBLzL54I_v4d0",
    "Pinamar, Bs As": "1i-0gOU_ksvpr11NfNBcu8-d_gpwOBsBHSXESSGFtfPk",
    "Posadas, Misiones": "1iX5fZfGlxenDqpfVow2a7qFUkwp4W_B80Clg6UEntlU",
    "Primero de Mayo, Misiones": "1Qyd9weI8EItQsbMxkWA0CEPS-sIHt6muKnboydK1jGw",
    "Pueblo Cazes, Entre Ríos": "16Nmt6S6Uk-Li8MokFfHPbQ_rjayAHfxvAvj9j85OROE",
    "Puerto Deseado, Santa Cruz": "1uczrdfhnTmVJMZx3uRMgk-mrKq8-G2DY5MACaocg_ao",
    "Puerto Iguazú, Misiones": "1eofYE40MHjwYWdNQIry-5xtz4NPYOetF4h3e4VQLFcw",
    "Puerto Madryn, Chubut": "133vWvJ8FwDc9IQE6Vq9JP90VcbccjCUat4AZUnnq4CQ",
    "Pérez Millan, Bs As": "1f-0D94esOEbDJ1XdznBDvGEja0vyDRRzsoNEWMXxCU0",
    "Quimili, Santiago del Estero": "1Nslk1ZKG7Xl4xT34x0OOFF0Qhwt9mhMr07KLkeNMfxU",
    "Quitilipi, Chaco": "1L4twuU7bgxOjzrMta1heBw5QCPI6cQii-Bw4hFItVdY",
    "Rada Tilly, Chubut": "1jB6aZAWBO01Xkii1ar53Uwc6U5_GdMQGl-I5d4FdF0Y",
    "Rafaela, Santa Fe": "1yvpJm74UedKBvOWcHAWpl9k-PG5Onr-HMFmpJBHPzK0",
    "Rawson, Chubut": "10KreOmC8mRkzhAY-OQ3PaeShCpE2Ka5tqW6gFk2vyso",
    "Resistencia, Chaco": "1RS0Sx8GQoFLqHMN_9d4SyCKHggDYuW-9i89wuo3SsYc",
    "Rio Ceballos, Córdoba": "1nF3nPomap2jgoUmo6MKeVK2ubKt343uroUhQXm6W9Qs",
    "Rio Cuarto, Cordoba": "14z4XbV6IOaqjGNKohjij3Yp4ECf-CB78jHJUKjxt3eo",
    "Rio Grande, Tierra del Fuego": "1zEzSGs5WPHwBGEycIPTmaL_uaGC9AAsXwZgQN3y1jek",
    "Rio Tercero, Cordoba": "1qABRV62jTAkPDMvGN3FleND7tFAv1vr07pTip_IRHik",
    "Rivera, Bs As": "1gnTK7nCZ41ktn-BCoLhz3Ah9NPAOVzZXPY4W_sRY8_0",
    "Rolon, La Pampa": "1lgMEgM03I811VR9VFNbSJd7FcM7k3bhO67JCGaUAVKg",
    "Rosario del Tala, Entre Ríos": "17y0mM76vWiE2bQOEBlT0JdwVu46lx6fZwz00mwTURj4",
    "Río Gallegos, Santa Cruz": "1fFghRzvHSr767ZGS9YjSfe_iEFMtHTSlRnK1VE4mTmE",
    "Saenz Peña, Chaco": "1XCvlyudvvWTMpN55zY1nypCQXdTpMnSI5qoemEKAGvw",
    "Saladillo, Bs As": "1fZEGFwwzswjZsgdMvuP5HeojAWoq2xqjrLMXaLA0iqM",
    "Salsipuedes, Córdoba": "1Ps1TtEhT2wtxel9c9o7cyW2ylagbLloBj4weg-e_yww",
    "Salta, Salta": "1nMvxzTLJYLyo7CTEr0oqrcvFSP54kK-Z41ZjAvDUW3w",
    "San Antonio Oeste, Río Negro": "1_ZS9fxY46MAka29c2wFJVfhWdHaQ3JaK7zv3_C5Dtnk",
    "San Bernardo, Bs As": "1ArDB6iaeORyzdhzO_QF9N-rpBCif4i9Drkb514bSmdw",
    "San Clemente, Bs As": "143hXSJWLXtXyj7Aq49alxExXNACig7eCstiFluRhfGY",
    "San Cristobal, Santa Fe": "1Txw8OvlEJA1jjHGM_zDBuPXIt57NQ54hVJXUtcqyGC0",
    "San Esteban, Córdoba": "1vvwpv-KD37CddiYf8EN0sZlTn5C4tPqKUlqUseLTxXY",
    "San Fernando, Catamarca": "1eYmFHG3EaUDdwgy0se-OdpCCT6bgqFqC_s19_TgqeJ8",
    "San Francisco, Córdoba": "19F7Je5OF7gsorUW3AsRg565SJpL10Gtz3pUK0Wjc2gs",
    "San Gregorio, Santa Fe": "1ggJ_d9oXgmRlSR7Ypfk8uASDnjQFnoKgjV7pXDfSM0I",
    "San Javier, Cordoba": "1wZ-2nBcu_i5F4wWVquinw63zqjzOSiRVPRB0t9szbeU",
    "San Jose, Entre Rios": "1vceTuriUV8viP4zlC7gcmmW_46Bj3J-Ejbtd2f9JSUo",
    "San Juan, San Juan": "11ZEiGQaHy2UVgoaAJvaYJjUFGWBd678xxEYyx0xPQ38",
    "San Luis, San Luis": "1dEJITSDfM7bl9afw4AH25ddOk0tOm3uG5qiebdVwaSs",
    "San Marcos Sierras, Cordoba": "1qralo8pXks0xbunPZ8oVxirAqQsd-p0VQpuHNWeXRRk",
    "San Martin De Los Andes, Neuquen": "1Zoa1s-gSmGqc7zmsVT-nxgYtBrfBpAQifEnEBqm1uJo",
    "San Pedro, Bs As": "1e3YOqDOWkdFHk9pdZ16KsFPhizKte4Rpb-bAEvzXG5w",
    "San Pedro, Jujuy": "1VGMiUBYHN0NA6zxE_V8HWRS-qz5fJf6EBZwa5KJSRf0",
    "San Rafael, Mendoza": "1SzwUVxrH9rynV785UaBOjniiL3lA0zrXuAE3A4A7Tis",
    "San Salvador de Jujuy, Jujuy": "1nTnKndAtHcq58sBPJVCxUAJfDBzzLylWqDwPtqlQlcg",
    "San Salvador, Entre Ríos": "1gaDhWUgK2WRGBipckVCVE7bFj5lS49CKHItLe5zRTfg",
    "San Vicente, Misiones": "1iQ6vCRXLPCNA45r_js2QuqaRug5dMRmW3leFme66ne8",
    "Santa Fe, Santa Fe": "1AAg-0uiVhfQ7Fcvzv39aAj7t_3w4yOrK7nPD9cViUdU",
    "Santa Rosa, La Pampa": "1eR_uWRUcTbAF5F19Voz9tKEUnFosQCHkwp-bMXvyMVw",
    "Santa Sylvina, Chaco": "1WFbxKTEC5t3ofvzextqnriG5Xl-sK95Q8qQW1pN0aIE",
    "Santa Teresita, Bs As": "1g7M5TzX_APR2CYQ3YUMC9_9wivmEa1scr06x0ahrmBU",
    "Santiago del Estero, Santiago del Estero": "1a0RGJc30LKql7vZaNF5lTSRk8ILeNkJtkvOUnWHsntY",
    "Sierra de la Ventana, Bs As": "1moyTrcWPOHaD34bk07Ty7c4a2IpW_MIZ7V23S0Oh5bA",
    "Smith, Bs As": "1ooFaCjo_O3256GOzO2C8uJXCiPR6Zp7LtzO7mIAqHLU",
    "Sunchales, Santa Fe": "1lhuH6jSCPvWdddGmuVyXi-3cQRl610wzsNqo19P6Afc",
    "Tacural, Santa Fe": "1G17wBJ-191SJvy6zXLF4uafGwNTS29M9lDAnQK4Vx0g",
    "Tandil, Bs As": "1Ue8hk3PAFRbShzs5Ug1yplw1igaUHHDc7dKf-S-Nrcs",
    "Tartagal, Salta": "1Q80SMBATG5Ng_Tf7ex6ltEUzWbo7vbJmopLS6osjW7U",
    "Tolhuin, Tierra del Fuego": "1G5MVD4qfDcXzDO3SGmukx7d2CU9WAg20aNO-l3hrw5o",
    "Trelew, Chubut": "11M1G-HcvVdnI9mKt7iiy1aYjMKjHyvrggubazSXus4Y",
    "Trenque Lauquen, Bs As": "1XRDCSfp_WZiT5AEmTP8FljqLpAp2xcmdgT0YWP-NSWw",
    "Tres Arroyos, Bs As": "19wi5KLIlDhKjw3TI-L2Sf2gYxScJCAMNfPpOgzeK55k",
    "Tres Lagos, Santa Cruz": "1j0XrwIyFqkUm0l_mWfKxC2Luna5jj_Pi8X-bsvHpU68",
    "Trevelin, Chubut": "1MoCfjRzprp1KsnZ17t6lMVgeHBPbFko-m2href-6LKc",
    "Tunuyan, Mendoza": "1Zg1JnRLnY4eYkm7fxBHXCrcAi7f7siROpUfjruP7Q_I",
    "Ubajay, Entre Ríos": "1WgmA_zqZyIWS2up8PO_OnxpcbCUMH4p-IUH05r9qcXk",
    "Urdinarrain, Entre Ríos": "1xzSBlOtWr2JrovzgJfo7r_sSRSiMBxhCFPlL9Od60wE",
    "Ushuaia, Tierra del Fuego": "1iBkJLt5O28W743w_cUWpOsIWV23YEZNywfEQmb08BwI",
    "Uspallata, Mendoza": "1Q8mt3H4gramwFXGQ2U38BAEKoio1ZVqwYC-vFjg9lC8",
    "Valcheta, Río Negro": "1SjecZZpy08JQngqqG3lCorJjXQSoOEpB2zfl7vCImwc",
    "Valle Chico, Catamarca": "1a6gKNiZG7hcgmzifpJjXKqVLebxnKt-F4udlcxjUhhw",
    "Venado Tuerto, Santa Fe": "1D_FiHw_uEqAG29nf07LYN4ARawrvtywNwFIWSnFjHqY",
    "Victoria, Entre Ríos": "1B6DDWSfOPZqOpjJrgcoq5roMlsptaBoLZWLcn-D-M5I",
    "Viedma, Río Negro": "1gSBztsRaCczAQNjzACmU-o79Y_wVMNCVNgwP8cXZceU",
    "Villa Angela, Chaco": "1-cv8S5HAKRYjp3_2fY-xFMR9d8_vyoFZYG9yxRXvzc8",
    "Villa Carlos Paz, Cordoba": "1FqTuBWiGzS3mKrH-ZE4gf_nAfWDH8aS8am671Rcz5zo",
    "Villa Clara, Entre Ríos": "12tERloQwWU5MLHIrDiCDhbYqZra4WV26vn_QEMwXP28",
    "Villa Dolores, Cordoba": "1WcpYSNSvwfuwdPztVRv0rjyl8JcaqZ2UaVVJWesYVGs",
    "Villa Domínguez, Entre Ríos": "1si9NXqYNt1qxGHfij1dM8FYkm9zi6NkmbmUr3iSUsZI",
    "Villa Dos Trece, Formosa": "18bLfnOfusZUqepclbQ_wHrgwjsXJQPFAtO32QqYcYBU",
    "Villa Elisa, Entre Ríos": "1X6-HZlKxwAOPlTz8i8GG26aOn0mJiHi7MJl4A4DY6QY",
    "Villa Gesell, Bs As": "1lNc2kouMF8NVr1tvLSfNNRyOKgLVUOgjNWFb6LcFgGE",
    "Villa La Angostura, Neuquén": "1A_1PdBsYDc43UgsnCqVpv2a1cczbLfY08VZPFoI-x6o",
    "Villa Maria, Cordoba": "1o3qkxeO-SxBd3OvAlTbEi77yP_azDdfEjHGQJ3D7pg8",
    "Villa Mercedes, San Luis": "1v5lgUs3pMp_EYMWiv3zkvdYkd8lVpBtVRJMDV6xV5iA",
    "Villa Regina, Río Negro": "1Adnj4mr2j00DYM8sooRw59CDTOKKmQIhDhX2P49K57g",
    "Villa del Totoral, Cordoba": "1nQfh-ztZIqf1Fxy5zby9EoGONOOfqLuwt_fsf51NLk8",
    "Villaguay, Entre Ríos": "11h_1hBNjVU449GVmGTrC8kBa9_MDvwkDd957Yxiz6lg",
    "Villalonga, Bs As": "1mrfaQemtzAl0RBZnwqIoEDK9CDoZAcRyY78lNsm9N6o",
    "Zapala, Neuquen": "1ygx5Iwn8BvwqSnb0Iicuq7bzvOeCaCjFXTaOg41mXTs",
    "Zarate, Bs As": "1mHIji1DrWNskRt_mDSKuhyVxrV7seDTGwAM3V3GCwt8",
    "Arroyito, Cordoba": "1CEQ6h9-uO56PvTuT_N-gQj0Sg7B-QrioBOoHD7z1nco",
    "Cortaderas, San Luis": "1k2LGt3OPpWopbQoKysCHY6gTXmNR66GfVI9Qf0W3Mmk",
    "Copia Chamical, La Rioja": "1jIpxG1Vk4WB6pfdAPfY9L2TC0C9WP7DG1Cbz6GJLNnQ",
    "Copia San Antonio De Areco": "1cCKPb8T2T4h9Gdq3L5tmiU9BsqiFOdX7KgPrOsiJh4Y",
}

# Region mapping for filtering by province/region
LOCATION_REGIONS = {
    "SUR": ["9 de Julio, Bs As", "Allen, Río Negro", "Alpachiri, La Pampa", "Azul, Bs As", "Bahia Blanca, Bs As", "Bahía San Blas, Bs As", "Bariloche, Río Negro", "Benito Juarez, Bs As", "Bernasconi, La Pampa", "Carhué, Bs As", "Carlos Casares, Bs As", "Carmen de Patagones, Bs As", "Catriel, Río Negro", "Chimpay, Río Negro", "Choele Choel, Río Negro", "Chos Malal, Neuquén", "Cipolletti, Río Negro", "Coronel Dorrego, Bs As", "Coronel Suarez, Bs As", "Eduardo Castex, La Pampa", "El Bolson, Río Negro", "Esquel, Chubut", "Fernandez Oro, Río Negro", "General Roca, Río Negro", "Gral. Campos, La Pampa", "Gral. Pico, La Pampa", "Gral. San Martín, La Pampa", "Guatraché, La Pampa", "Jaureguí, Bs As", "Junín de los Andes, Neuquén", "La Niña, Bs. As.", "Lago Puelo, Chubut", "Las Grutas, Río Negro", "Macachin, La Pampa", "Medanos, Bs As", "Mercedes, Bs As", "Moctezuma, Bs As", "Monte Hermoso, Bs As", "Neuquén, Neuquén", "Olavarría, Bs As", "Pedro Luro, Bs As", "Pehuajó, Bs As", "Pigüé, Bs As", "Rawson, Chubut", "Rivera, Bs As", "Rolon, La Pampa", "San Antonio Oeste, Río Negro", "San Martin De Los Andes, Neuquen", "Santa Rosa, La Pampa", "Sierra de la Ventana, Bs As", "Smith, Bs As", "Tres Arroyos, Bs As", "Trevelin, Chubut", "Valcheta, Río Negro", "Viedma, Río Negro", "Villa La Angostura, Neuquén", "Villa Regina, Río Negro", "Villalonga, Bs As", "Zapala, Neuquen"],
    "NORTE": ["Aguilares, Tucuman", "Alberdi, Tucuman", "Alem, Misiones", "Bella Vista, Corrientes", "Campana, Bs As", "Chajari, Entre rios", "Charata, Chaco", "Clorinda, formosa", "Concepción, Tucuman", "Concordia, Entre Ríos", "Corrientes, Corrientes", "Curuzú Cuatiá, Corrientes", "El Colorado, Formosa", "Eldorado, Misiones", "Federación, Entre Rios", "Formosa, Formosa", "General Mosconi, Salta", "Goya, Corrientes", "Icaño, Santiago del Estero", "Jardín America, Misiones", "La Banda, Santiago del Estero", "Ledesma, Jujuy", "Mercedes, Corrientes", "Metán, Salta", "Monteros, Tucuman", "Oberá, Misiones", "Paso de los Libres, Corrientes", "Posadas, Misiones", "Primero de Mayo, Misiones", "Puerto Iguazú, Misiones", "Quimili, Santiago del Estero", "Quitilipi, Chaco", "Resistencia, Chaco", "Saenz Peña, Chaco", "Salta, Salta", "San Pedro, Jujuy", "San Salvador de Jujuy, Jujuy", "San Vicente, Misiones", "Santa Sylvina, Chaco", "Santiago del Estero, Santiago del Estero", "Tartagal, Salta", "Victoria, Entre Ríos", "Villa Angela, Chaco", "Villa Dos Trece, Formosa", "Zarate, Bs As"],
    "CENTRO": ["Alcaraz, Entre Ríos", "Ayacucho, Bs As", "Basavilbaso, Entre Rios", "Bovril, Entre Ríos", "Carilo, Bs As", "Castelli, Bs As", "Ceres, Santa Fe", "Chascomús, Bs As", "Colon, entre rios", "Colonia Avigdor, Entre Ríos", "Concepción del Uruguay, Entre Rios", "Coronel Pringles, Bs As", "Curupaytí, Santa Fe", "Dolores, Bs As", "Gral. Campos, Entre Ríos", "Gualeguay, Entre Ríos", "Gualeguaychú, Entre Ríos", "Hasenkamp, Entre Ríos", "Humberto Primo, Santa Fe", "Ingeniero Sajaroff, Entre Ríos", "Juan Madariaga, Bs. As.", "Laprida, Bs As", "Las Palmeras, Santa Fe", "Lehmann, Santa Fe", "Lobería, Bs As", "Los Acantilados, Bs As", "Mar de Ajo, Bs As", "Mar del Plata, Bs As", "María Grande, Entre Ríos", "Miramar, Bs As", "Moises Ville, Santa Fe", "Necochea, Bs As", "Nogoyá, Entre Ríos", "Palacios, Santa Fe", "Paraná, Entre Ríos", "Pedernal, Entre Ríos", "Pérez Millan, Bs As", "Pinamar, Bs As", "Pueblo Cazes, Entre Ríos", "Rafaela, Santa Fe", "Rosario del Tala, Entre Ríos", "Saladillo, Bs As", "San Bernardo, Bs As", "San Clemente, Bs As", "San Cristobal, Santa Fe", "San Francisco, Córdoba", "San Jose, Entre Rios", "San Pedro, Bs As", "San Salvador, Entre Ríos", "Santa Fe, Santa Fe", "Santa Teresita, Bs As", "Sunchales, Santa Fe", "Tacural, Santa Fe", "Tandil, Bs As", "Trenque Lauquen, Bs As", "Ubajay, Entre Ríos", "Urdinarrain, Entre Ríos", "Villa Clara, Entre Ríos", "Villa Domínguez, Entre Ríos", "Villa Elisa, Entre Ríos", "Villa Gesell, Bs As", "Villaguay, Entre Ríos"],
    "CUYO": ["Alta Gracia, Cordoba", "Arteaga, Santa Fe", "Barreal S juan", "Capilla del Monte, Cordoba", "Carpintería, San Luis", "Casilda, Santa Fe", "Caucete, San Juan", "Copia Chamical, La Rioja", "Copia San Antonio De Areco", "Cosquín, Córdoba", "Cruz del Eje, Córdoba", "Gral Alvear, Mendoza", "Jesus Maria, Cordoba", "Junín, Bs As", "La Carlota, Córdoba", "La Cumbre, Cordoba", "La Falda, Cordoba", "La Rioja, La Rioja", "Lincoln, Bs As", "Malargüe, Mendoza", "Merlo, San Luis", "Mina Clavero, Cordoba", "Pergamino, Bs As", "Rio Ceballos, Córdoba", "Rio Cuarto, Cordoba", "Rio Tercero, Cordoba", "Salsipuedes, Córdoba", "San Esteban, Córdoba", "San Fernando, Catamarca", "San Gregorio, Santa Fe", "San Javier, Cordoba", "San Juan, San Juan", "San Luis, San Luis", "San Marcos Sierras, Cordoba", "San Rafael, Mendoza", "Tunuyan, Mendoza", "Uspallata, Mendoza", "Valle Chico, Catamarca", "Venado Tuerto, Santa Fe", "Villa Carlos Paz, Cordoba", "Villa Dolores, Cordoba", "Villa Maria, Cordoba", "Villa Mercedes, San Luis", "Villa del Totoral, Cordoba", "Arroyito, Cordoba", "Cortaderas, San Luis"],
    "FDM": ["Caleta Córdova, Chubut", "Comodoro Rivadavia, Chubut", "El Calafate, Santa Cruz", "Puerto Deseado, Santa Cruz", "Puerto Madryn, Chubut", "Rada Tilly, Chubut", "Rio Grande, Tierra del Fuego", "Río Gallegos, Santa Cruz", "Tolhuin, Tierra del Fuego", "Trelew, Chubut", "Tres Lagos, Santa Cruz", "Ushuaia, Tierra del Fuego"],
}

CURRENT_ROUND = '5786'

# Province aliases -> canonical province name. Used to derive province from the
# location name (e.g. "General Roca, Río Negro") without reading the sheet,
# which avoids exhausting the Google Sheets API quota.
PROVINCE_ALIASES = {
    'Buenos Aires': ['bs as', 'bs. as', 'buenos aires', 'caba', 'capital federal'],
    'Córdoba': ['cordoba', 'córdoba'],
    'Santa Fe': ['santa fe'],
    'Mendoza': ['mendoza'],
    'Tucumán': ['tucuman', 'tucumán'],
    'Entre Ríos': ['entre rios', 'entre ríos'],
    'Salta': ['salta'],
    'Chaco': ['chaco'],
    'Corrientes': ['corrientes'],
    'Misiones': ['misiones'],
    'Santiago del Estero': ['santiago del estero'],
    'San Juan': ['san juan', 's juan'],
    'Jujuy': ['jujuy'],
    'Río Negro': ['rio negro', 'río negro'],
    'Neuquén': ['neuquen', 'neuquén'],
    'Formosa': ['formosa'],
    'Chubut': ['chubut'],
    'San Luis': ['san luis'],
    'Catamarca': ['catamarca'],
    'La Rioja': ['la rioja'],
    'La Pampa': ['la pampa'],
    'Santa Cruz': ['santa cruz'],
    'Tierra del Fuego': ['tierra del fuego'],
}


def province_from_name(name: str) -> str:
    """Derive the province from a location name without reading the sheet."""
    lowered = name.lower()
    suffix = lowered.split(',')[-1].strip() if ',' in lowered else lowered
    # Match the part after the comma first, then the whole name
    for candidate in (suffix, lowered):
        for province, aliases in PROVINCE_ALIASES.items():
            for alias in aliases:
                if alias in candidate:
                    return province
    return "Sin Provincia"


def find_round_column(headers) -> Optional[int]:
    """Find the column index for the current Jewish-calendar round.
    Prefers CURRENT_ROUND; otherwise falls back to the highest 57xx year found."""
    import re
    for i, header in enumerate(headers):
        if CURRENT_ROUND in str(header):
            return i
    best_year = -1
    best_index = None
    for i, header in enumerate(headers):
        m = re.search(r'(57\d{2})', str(header))
        if m and int(m.group(1)) > best_year:
            best_year = int(m.group(1))
            best_index = i
    return best_index



# Create the main app
app = FastAPI()
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Models
class AuthRequest(BaseModel):
    email: str

class AuthResponse(BaseModel):
    success: bool
    message: str
    email: Optional[str] = None
    is_super_admin: Optional[bool] = False

class AddUserRequest(BaseModel):
    email: str
    provinces: List[str] = []  # List of allowed provinces

class UserListResponse(BaseModel):
    email: str
    added_by: Optional[str] = None
    created_at: Optional[str] = None
    provinces: List[str] = []  # List of allowed provinces

class UpdateUserProvincesRequest(BaseModel):
    email: str
    provinces: List[str]

class LocationInfo(BaseModel):
    name: str
    sheet_id: str
    province: Optional[str] = "Sin Provincia"

class PersonData(BaseModel):
    row_index: int
    nombre: str
    whatsapp: str
    otros_contacto: str
    direccion: str
    direccion_secundaria: Optional[str] = None
    mail: str
    referencia: str
    observaciones: str
    tipo_entrega: str
    antes_contacto: Optional[bool] = None
    antes_notas: Optional[str] = None
    despues_encontrado: Optional[bool] = None
    despues_que_hizo: Optional[str] = None

class UpdateBeforeVisit(BaseModel):
    row_index: int
    contacto: bool
    notas: str

class UpdateAfterVisit(BaseModel):
    row_index: int
    encontrado: Optional[bool] = None
    que_hizo: List[str]  # Items list
    que_hizo_texto: str  # Free text
    observaciones: str

class UpdateTipoEntrega(BaseModel):
    row_index: int
    tipo_entrega: str

class ExPersonData(BaseModel):
    row_index: int
    nombre: str
    info: Optional[str] = None
    telefono: Optional[str] = None
    direccion: Optional[str] = None
    observaciones: Optional[str] = None

class AddPersonRequest(BaseModel):
    nombre: str
    whatsapp: str
    otros_contacto: str
    direccion: str
    mail: str
    referencia: str
    observaciones: str
    tipo_entrega: str

# Retry decorator for Google Sheets API calls
@retry(
    reraise=True,
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    retry=retry_if_exception_type(gspread.exceptions.APIError)
)
def safe_sheet_operation(func, *args, **kwargs):
    try:
        return func(*args, **kwargs)
    except gspread.exceptions.APIError as e:
        if hasattr(e, 'response') and hasattr(e.response, 'status_code') and e.response.status_code == 429:
            logger.warning("Rate limit hit, retrying...")
            raise
        logger.error(f"Google Sheets API error: {str(e)}")
        raise HTTPException(status_code=500, detail="Error accessing Google Sheets")

# Auth middleware
async def verify_email(authorization: str = Header(None)):
    if not authorization:
        raise HTTPException(status_code=401, detail="Email required")
    
    # Check if user is in super admins
    if authorization in SUPER_ADMIN_EMAILS:
        return authorization
    
    # Check if user is in database
    user = await db.authorized_users.find_one({"email": authorization})
    if user:
        return authorization
    
    raise HTTPException(status_code=403, detail="Unauthorized email")

async def verify_super_admin(authorization: str = Header(None)):
    if not authorization:
        raise HTTPException(status_code=401, detail="Email required")
    if authorization not in SUPER_ADMIN_EMAILS:
        raise HTTPException(status_code=403, detail="Only super admins can perform this action")
    return authorization

# Routes
@api_router.post("/auth/login", response_model=AuthResponse)
async def login(auth_req: AuthRequest):
    """Verify if email is authorized"""
    email = auth_req.email.lower().strip()
    
    # Check if super admin
    if email in SUPER_ADMIN_EMAILS:
        return AuthResponse(
            success=True,
            message="Acceso autorizado",
            email=email,
            is_super_admin=True
        )
    
    # Check if in database
    user = await db.authorized_users.find_one({"email": email})
    if user:
        return AuthResponse(
            success=True,
            message="Acceso autorizado",
            email=email,
            is_super_admin=False
        )
    
    return AuthResponse(
        success=False,
        message="Email no autorizado. Contacta al administrador."
    )

@api_router.get("/locations", response_model=List[LocationInfo])
async def get_locations(email: str = Header(None, alias="authorization")):
    """Get list of available locations grouped by province"""
    await verify_email(email)
    
    # Province is derived from the location name (no Google Sheets reads),
    # which keeps this endpoint fast and avoids exhausting the API quota.
    locations_list = [
        {
            "name": name,
            "sheet_id": sheet_id,
            "province": province_from_name(name),
        }
        for name, sheet_id in LOCATIONS.items()
    ]

    return locations_list

@api_router.get("/users", response_model=List[UserListResponse])
async def get_users(email: str = Header(None, alias="authorization")):
    """Get list of authorized users (super admin only)"""
    await verify_super_admin(email)
    
    # Get users from database
    users = await db.authorized_users.find().to_list(1000)
    
    # Add super admins to the list
    result = []
    for admin_email in SUPER_ADMIN_EMAILS:
        result.append(UserListResponse(
            email=admin_email,
            added_by="System",
            created_at="N/A"
        ))
    
    # Add database users
    for user in users:
        result.append(UserListResponse(
            email=user.get("email"),
            added_by=user.get("added_by", "Unknown"),
            created_at=user.get("created_at", "Unknown"),
            provinces=user.get("provinces", [])
        ))
    
    return result

@api_router.post("/users/add")
async def add_user(
    user_req: AddUserRequest,
    email: str = Header(None, alias="authorization")
):
    """Add a new authorized user (super admin only)"""
    await verify_super_admin(email)
    
    new_email = user_req.email.lower().strip()
    
    # Check if already exists
    if new_email in SUPER_ADMIN_EMAILS:
        return {"success": False, "message": "Este email ya es super administrador"}
    
    existing = await db.authorized_users.find_one({"email": new_email})
    if existing:
        return {"success": False, "message": "Este email ya está autorizado"}
    
    # Add to database with provinces
    await db.authorized_users.insert_one({
        "email": new_email,
        "added_by": email,
        "created_at": datetime.utcnow().isoformat(),
        "provinces": user_req.provinces
    })
    
    return {"success": True, "message": f"Usuario {new_email} agregado correctamente"}

@api_router.put("/users/provinces")
async def update_user_provinces(
    update_req: UpdateUserProvincesRequest,
    email: str = Header(None, alias="authorization")
):
    """Update allowed provinces for a user (super admin only)"""
    await verify_super_admin(email)
    
    user_email = update_req.email.lower().strip()
    
    # Cannot modify super admins
    if user_email in SUPER_ADMIN_EMAILS:
        return {"success": False, "message": "Los super administradores tienen acceso a todo"}
    
    # Update in database
    result = await db.authorized_users.update_one(
        {"email": user_email},
        {"$set": {"provinces": update_req.provinces}}
    )
    
    if result.modified_count > 0 or result.matched_count > 0:
        return {"success": True, "message": f"Provincias actualizadas para {user_email}"}
    else:
        return {"success": False, "message": "Usuario no encontrado"}

@api_router.get("/users/my-provinces")
async def get_my_provinces(email: str = Header(None, alias="authorization")):
    """Get provinces allowed for the current user"""
    await verify_email(email)
    
    email_lower = email.lower().strip()
    
    # Super admins have access to all
    if email_lower in [e.lower() for e in SUPER_ADMIN_EMAILS]:
        return {"provinces": ["*"], "is_super_admin": True}
    
    # Get user provinces from database
    user = await db.authorized_users.find_one({"email": email_lower})
    if user:
        return {"provinces": user.get("provinces", []), "is_super_admin": False}
    
    return {"provinces": [], "is_super_admin": False}

@api_router.delete("/users/{user_email}")
async def remove_user(
    user_email: str,
    email: str = Header(None, alias="authorization")
):
    """Remove an authorized user (super admin only)"""
    await verify_super_admin(email)
    
    user_email = user_email.lower().strip()
    
    # Cannot remove super admins
    if user_email in SUPER_ADMIN_EMAILS:
        return {"success": False, "message": "No se puede eliminar un super administrador"}
    
    # Remove from database
    result = await db.authorized_users.delete_one({"email": user_email})
    
    if result.deleted_count > 0:
        return {"success": True, "message": f"Usuario {user_email} eliminado correctamente"}
    else:
        return {"success": False, "message": "Usuario no encontrado"}

@api_router.get("/persons/{location_name}", response_model=List[PersonData])
async def get_persons(location_name: str, email: str = Header(None, alias="authorization")):
    """Get all persons from a specific location sheet"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    # Serve from short-lived cache to protect the shared Google API quota
    cached_persons = _persons_cache_get(location_name)
    if cached_persons is not None:
        return cached_persons
    
    try:
        # Run in thread pool to avoid blocking
        def get_sheet_data():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            return safe_sheet_operation(sheet.get_all_values)
        
        all_values = await asyncio.to_thread(get_sheet_data)
        
        if len(all_values) < 2:
            _persons_cache_set(location_name, [])
            return []
        
        # Parse header to find column indices
        headers = all_values[0]
        
        # Log headers for debugging
        logger.info(f"Sheet headers: {headers}")
        
        # Dynamically find column indices based on header names
        base_cols = {}
        for i, header in enumerate(headers):
            header_lower = str(header).lower().strip()
            if header_lower == 'nombre':
                base_cols['nombre'] = i
            elif 'whatsapp' in header_lower:
                base_cols['whatsapp'] = i
            elif 'otros' in header_lower:
                base_cols['otros'] = i
            elif 'direccion primaria' in header_lower or (header_lower == 'direccion primaria'):
                base_cols['direccion'] = i
            elif 'direccion secundaria' in header_lower or (header_lower == 'direccion secundaria'):
                base_cols['direccion_secundaria'] = i
            elif header_lower == 'email' or 'mail' in header_lower:
                base_cols['mail'] = i
            elif header_lower == 'referencia':
                base_cols['referencia'] = i
            elif 'obsevacion' in header_lower or 'observacion' in header_lower:
                base_cols['observaciones'] = i
            elif 'tipo' in header_lower and ('visita' in header_lower or 'entrega' in header_lower):
                base_cols['tipo_entrega'] = i
        
        # Set defaults if not found
        if 'nombre' not in base_cols:
            base_cols['nombre'] = 1
        if 'whatsapp' not in base_cols:
            base_cols['whatsapp'] = 2
        if 'otros' not in base_cols:
            base_cols['otros'] = 3
        if 'direccion' not in base_cols:
            base_cols['direccion'] = 4
        if 'mail' not in base_cols:
            base_cols['mail'] = 5
        if 'referencia' not in base_cols:
            base_cols['referencia'] = 6
        if 'observaciones' not in base_cols:
            base_cols['observaciones'] = 7
        if 'tipo_entrega' not in base_cols:
            base_cols['tipo_entrega'] = 8
        
        logger.info(f"Column mapping: {base_cols}")
        
        # Find the column index for current round (dynamic: prefers CURRENT_ROUND,
        # falls back to the highest 57xx year column present in this sheet)
        round_col_index = find_round_column(headers)
        
        persons = []
        for idx, row in enumerate(all_values[1:], start=2):  # Start from row 2 (1-indexed)
            # Ensure row has enough columns
            while len(row) < max(base_cols.values()) + 2:
                row.append('')
            
            # Get current round data
            round_data = row[round_col_index] if round_col_index and len(row) > round_col_index else ''
            
            # Parse round data - Format: "Encontrado/No encontrado - items - texto"
            despues_encontrado = None
            despues_que_hizo = None
            
            if round_data and round_data.strip():
                # Parse encontrado status
                if 'No encontrado' in round_data:
                    despues_encontrado = False
                elif 'Encontrado' in round_data:
                    despues_encontrado = True
                
                # Store the full string for display (minus the encontrado part)
                despues_que_hizo = round_data
            
            person = PersonData(
                row_index=idx,
                nombre=row[base_cols['nombre']],
                whatsapp=row[base_cols['whatsapp']],
                otros_contacto=row[base_cols['otros']],
                direccion=row[base_cols['direccion']],
                direccion_secundaria=row[base_cols['direccion_secundaria']] if 'direccion_secundaria' in base_cols and len(row) > base_cols['direccion_secundaria'] else None,
                mail=row[base_cols['mail']],
                referencia=row[base_cols['referencia']],
                observaciones=row[base_cols['observaciones']],
                tipo_entrega=row[base_cols['tipo_entrega']],
                antes_contacto=None,  # Will be loaded from local storage on frontend
                antes_notas=None,
                despues_encontrado=despues_encontrado,
                despues_que_hizo=despues_que_hizo
            )
            persons.append(person)
        
        _persons_cache_set(location_name, persons)
        return persons
    
    except Exception as e:
        logger.error(f"Error fetching persons: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/persons/{location_name}/coordinates")
async def get_persons_with_coordinates(
    location_name: str, 
    tipo: str = None,
    email: str = Header(None, alias="authorization")
):
    """Get persons with geocoded coordinates (cached in MongoDB)"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        # First get persons from Google Sheets
        persons = await get_persons(location_name, email)
        
        # Filter by tipo if specified
        if tipo:
            tipo_lower = tipo.lower().strip()
            persons = [p for p in persons if p.tipo_entrega.lower().strip() == tipo_lower]
        
        # Get cached coordinates from MongoDB
        cache_collection = db.geocode_cache
        
        results = []
        addresses_to_geocode = []
        
        for person in persons:
            if not person.direccion or not person.direccion.strip():
                continue
            
            # Check cache
            cached = await cache_collection.find_one({"address": person.direccion})
            
            if cached and cached.get("lat") and cached.get("lng"):
                results.append({
                    "row_index": person.row_index,
                    "nombre": person.nombre,
                    "direccion": person.direccion,
                    "whatsapp": person.whatsapp,
                    "tipo_entrega": person.tipo_entrega,
                    "referencia": person.referencia,
                    "observaciones": person.observaciones,
                    "lat": cached["lat"],
                    "lng": cached["lng"]
                })
            else:
                addresses_to_geocode.append(person)
        
        # Geocode missing addresses using Photon (free OSM geocoder, no API key,
        # no strict rate limit, and it falls back to the town center reliably).
        import re, random
        batch = addresses_to_geocode[:25]  # Limit per request to avoid timeout
        geo_headers = {"User-Agent": "MitzvaTankApp/1.0"}
        async with httpx.AsyncClient(headers=geo_headers, timeout=15.0) as client:
            for person in batch:
                lat = lng = None
                city_level = False
                # Clean address: remove Plus Codes (XCJV+VV4) and postal codes (R8332)
                clean_address = person.direccion or ""
                clean_address = re.sub(r'[A-Z0-9]{4}\+[A-Z0-9]{2,3}', '', clean_address)
                clean_address = re.sub(r'[A-Z]\d{4}', '', clean_address)
                clean_address = re.sub(r'\s+', ' ', clean_address).strip()
                clean_address = clean_address.replace('Gral.', 'General')

                # Try full address first, then just the town/province as a fallback
                queries = []
                if clean_address:
                    queries.append(f"{clean_address}, {location_name}, Argentina")
                    queries.append(f"{clean_address}, Argentina")
                queries.append(f"{location_name}, Argentina")  # town center fallback

                for qi, q in enumerate(queries):
                    try:
                        resp = await client.get(
                            "https://photon.komoot.io/api/",
                            params={"q": q, "limit": 1}
                        )
                        if resp.status_code == 200:
                            feats = resp.json().get("features", [])
                            if feats:
                                coords = feats[0]["geometry"]["coordinates"]
                                lng = float(coords[0])
                                lat = float(coords[1])
                                city_level = (qi == len(queries) - 1 and len(queries) > 1)
                                break
                    except Exception as e:
                        logger.error(f"Geocode error '{q}': {e}")
                    await asyncio.sleep(0.15)

                if lat is not None and lng is not None:
                    # Slightly scatter town-center fallbacks so markers don't stack
                    if city_level:
                        lat += random.uniform(-0.004, 0.004)
                        lng += random.uniform(-0.004, 0.004)

                    await cache_collection.update_one(
                        {"address": person.direccion},
                        {"$set": {"address": person.direccion, "lat": lat, "lng": lng, "updated_at": datetime.utcnow().isoformat()}},
                        upsert=True
                    )
                    results.append({
                        "row_index": person.row_index,
                        "nombre": person.nombre,
                        "direccion": person.direccion,
                        "whatsapp": person.whatsapp,
                        "tipo_entrega": person.tipo_entrega,
                        "referencia": person.referencia,
                        "observaciones": person.observaciones,
                        "lat": lat,
                        "lng": lng
                    })
                    logger.info(f"Geocoded {person.nombre}: {lat}, {lng} (city_level={city_level})")
                else:
                    logger.warning(f"No geocode result for: {person.direccion}")

        return {
            "persons": results,
            "total": len(persons),
            "geocoded": len(results),
            "pending": max(0, len(addresses_to_geocode) - len(batch))
        }
    
    except Exception as e:
        logger.error(f"Error getting coordinates: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/ex/{location_name}", response_model=List[ExPersonData])
async def get_ex_persons(location_name: str, email: str = Header(None, alias="authorization")):
    """Get all persons from the 'ex' sheet (second sheet) of a location"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        def get_ex_sheet_data():
            spreadsheet = gc.open_by_key(LOCATIONS[location_name])
            # Get the second sheet (index 1) or sheet named 'ex'
            try:
                ex_sheet = spreadsheet.worksheet('ex')
            except gspread.exceptions.WorksheetNotFound:
                # Try to get by index
                worksheets = spreadsheet.worksheets()
                if len(worksheets) > 1:
                    ex_sheet = worksheets[1]
                else:
                    return []
            
            return safe_sheet_operation(ex_sheet.get_all_values)
        
        all_values = await asyncio.to_thread(get_ex_sheet_data)
        
        if not all_values or len(all_values) < 2:
            return []
        
        headers = all_values[0]
        logger.info(f"Ex sheet headers: {headers}")
        
        # Find column indices dynamically
        cols = {}
        for i, header in enumerate(headers):
            header_lower = str(header).lower().strip()
            if 'nombre' in header_lower:
                cols['nombre'] = i
            elif 'telefono' in header_lower or 'tel' in header_lower or 'whatsapp' in header_lower:
                cols['telefono'] = i
            elif 'direccion' in header_lower:
                cols['direccion'] = i
            elif 'observacion' in header_lower or 'info' in header_lower or 'nota' in header_lower:
                cols['observaciones'] = i
        
        # Set defaults
        if 'nombre' not in cols:
            cols['nombre'] = 0
        
        ex_persons = []
        for idx, row in enumerate(all_values[1:], start=2):
            if not row or len(row) == 0:
                continue
            
            # Get nombre - skip if empty
            nombre = row[cols['nombre']] if len(row) > cols['nombre'] else ''
            if not nombre.strip():
                continue
            
            # Build info string from all available columns
            info_parts = []
            for i, value in enumerate(row):
                if i != cols['nombre'] and value and value.strip():
                    header_name = headers[i] if i < len(headers) else f'Col{i}'
                    info_parts.append(f"{header_name}: {value}")
            
            ex_person = ExPersonData(
                row_index=idx,
                nombre=nombre,
                info=" | ".join(info_parts) if info_parts else None,
                telefono=row[cols.get('telefono', -1)] if 'telefono' in cols and len(row) > cols['telefono'] else None,
                direccion=row[cols.get('direccion', -1)] if 'direccion' in cols and len(row) > cols['direccion'] else None,
                observaciones=row[cols.get('observaciones', -1)] if 'observaciones' in cols and len(row) > cols['observaciones'] else None,
            )
            ex_persons.append(ex_person)
        
        return ex_persons
    
    except Exception as e:
        logger.error(f"Error fetching ex persons: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/persons/{location_name}/after-visit")
async def update_after_visit(
    location_name: str,
    update: UpdateAfterVisit,
    email: str = Header(None, alias="authorization")
):
    """Update 'after visit' data for a person"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        def update_sheet():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            
            # Get current data
            headers = safe_sheet_operation(sheet.row_values, 1)
            round_col_index = None
            observaciones_col_index = None
            best_year = -1
            import re as _re
            
            for i, header in enumerate(headers, start=1):
                if CURRENT_ROUND in str(header):
                    round_col_index = i
                if 'observacion' in str(header).lower():
                    observaciones_col_index = i
            
            # Fallback: highest 57xx year column if CURRENT_ROUND not present
            if not round_col_index:
                for i, header in enumerate(headers, start=1):
                    m = _re.search(r'(57\d{2})', str(header))
                    if m and int(m.group(1)) > best_year:
                        best_year = int(m.group(1))
                        round_col_index = i
            
            if not round_col_index:
                raise ValueError(f"Column for round {CURRENT_ROUND} not found")
            
            # Build the cell value directly from user input
            parts = []
            if update.encontrado is not None:
                if update.encontrado:
                    parts.append("Encontrado")
                else:
                    parts.append("No encontrado")
            
            # Add selected items from que_hizo list
            if update.que_hizo:
                parts.extend(update.que_hizo)
            
            # Add free text if provided
            if update.que_hizo_texto and update.que_hizo_texto.strip():
                parts.append(update.que_hizo_texto.strip())
            
            new_value = " - ".join(parts) if parts else ""
            
            # Update round column
            safe_sheet_operation(sheet.update_cell, update.row_index, round_col_index, new_value)
            
            # Update observaciones column if exists and has content
            if observaciones_col_index and update.observaciones and update.observaciones.strip():
                safe_sheet_operation(sheet.update_cell, update.row_index, observaciones_col_index, update.observaciones.strip())
        
        await asyncio.to_thread(update_sheet)
        _persons_cache_invalidate(location_name)
        return {"success": True, "message": "Datos actualizados correctamente"}
    
    except Exception as e:
        logger.error(f"Error updating after visit: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/persons/{location_name}/add")
async def add_person(
    location_name: str,
    person: AddPersonRequest,
    email: str = Header(None, alias="authorization")
):
    """Add a new person to the location sheet"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        def add_to_sheet():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            
            # Get headers to know the structure
            headers = safe_sheet_operation(sheet.row_values, 1)
            
            # Build the row data based on column structure
            # Expected: ID, '', nombre, Whatsapp, Otros, '', Direccion Primaria, Direccion Secundaria, '', Referencia, Obsevaciones, Tipo visita (Caminando)
            new_row = [
                '',  # ID (auto)
                '',  # Empty
                person.nombre,
                person.whatsapp,
                person.otros_contacto,
                '',  # Empty
                person.direccion,
                '',  # Direccion Secundaria
                person.mail,
                person.referencia,
                person.observaciones,
                person.tipo_entrega,
            ]
            
            # Append the row
            safe_sheet_operation(sheet.append_row, new_row)
        
        await asyncio.to_thread(add_to_sheet)
        _persons_cache_invalidate(location_name)
        return {"success": True, "message": "Persona agregada correctamente"}
    
    except Exception as e:
        logger.error(f"Error adding person: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/persons/{location_name}/update-tipo")
async def update_tipo_entrega(
    location_name: str,
    update: UpdateTipoEntrega,
    email: str = Header(None, alias="authorization")
):
    """Update the delivery type (Tank/Caminando/Pendiente) for a person"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    # Validate tipo_entrega value
    valid_tipos = ['Tank', 'Caminando', 'Pendiente']
    if update.tipo_entrega not in valid_tipos:
        raise HTTPException(status_code=400, detail=f"Tipo de entrega inválido. Debe ser: {', '.join(valid_tipos)}")
    
    try:
        def update_sheet():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            
            # Get headers to find tipo_entrega column
            headers = safe_sheet_operation(sheet.row_values, 1)
            tipo_col_index = None
            
            for i, header in enumerate(headers, start=1):
                header_lower = str(header).lower().strip()
                if 'tipo' in header_lower and ('visita' in header_lower or 'entrega' in header_lower):
                    tipo_col_index = i
                    break
            
            if not tipo_col_index:
                raise ValueError("Column for tipo de visita not found")
            
            # Update the cell
            safe_sheet_operation(sheet.update_cell, update.row_index, tipo_col_index, update.tipo_entrega)
        
        await asyncio.to_thread(update_sheet)
        _persons_cache_invalidate(location_name)
        return {"success": True, "message": f"Tipo de entrega actualizado a {update.tipo_entrega}"}
    
    except Exception as e:
        logger.error(f"Error updating tipo entrega: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/locations/{location_name}/stats")
async def get_location_stats(
    location_name: str,
    email: str = Header(None, alias="authorization")
):
    """Get statistics for a location"""
    await verify_email(email)
    
    if location_name not in LOCATIONS:
        raise HTTPException(status_code=404, detail="Location not found")
    
    try:
        # Get all persons to calculate stats
        def get_stats():
            sheet = gc.open_by_key(LOCATIONS[location_name]).sheet1
            all_values = safe_sheet_operation(sheet.get_all_values)
            
            if len(all_values) < 2:
                return {"total": 0, "contactados": 0, "sin_contactar": 0}
            
            total = len(all_values) - 1  # Exclude header
            
            return {
                "total": total,
                "contactados": 0,  # Will be calculated from local storage on frontend
                "sin_contactar": total,
            }
        
        stats = await asyncio.to_thread(get_stats)
        return stats
    
    except Exception as e:
        logger.error(f"Error getting stats: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@api_router.get("/statistics")
async def get_statistics(email: str = Header(None, alias="authorization")):
    """Get aggregated statistics for 'Qué se hizo' items across all locations"""
    await verify_email(email)
    
    # Define the items we want to track (case-insensitive matching)
    tracked_items = ['Tefilin', 'Vela', 'Mezuza', 'Ois', 'Kit', 'Dvar Tora', 'Actividad']
    
    try:
        def calculate_stats():
            results = {
                "by_location": {},
                "by_province": {},
                "general": {item: 0 for item in tracked_items},
                "total_visits": 0,
                "total_encontrados": 0
            }
            
            for location_name, sheet_id in LOCATIONS.items():
                try:
                    sheet = gc.open_by_key(sheet_id).sheet1
                    all_values = safe_sheet_operation(sheet.get_all_values)
                    
                    if len(all_values) < 2:
                        continue
                    
                    headers = all_values[0]
                    
                    # Find the round column (dynamic: CURRENT_ROUND or highest 57xx)
                    round_col_index = find_round_column(headers)
                    
                    if round_col_index is None:
                        continue
                    
                    # Determine province from the location name (fast, no scan)
                    province = province_from_name(location_name)
                    
                    # Initialize location stats
                    location_stats = {item: 0 for item in tracked_items}
                    location_visits = 0
                    location_encontrados = 0
                    
                    # Parse each row's round data
                    for row in all_values[1:]:
                        if len(row) <= round_col_index:
                            continue
                        
                        round_data = str(row[round_col_index]).lower()
                        if not round_data.strip():
                            continue
                        
                        location_visits += 1
                        results["total_visits"] += 1
                        
                        if 'encontrado' in round_data and 'no encontrado' not in round_data:
                            location_encontrados += 1
                            results["total_encontrados"] += 1
                        
                        # Count each tracked item
                        for item in tracked_items:
                            # Count occurrences of the item in the data
                            count = round_data.count(item.lower())
                            location_stats[item] += count
                            results["general"][item] += count
                    
                    # Store location results
                    results["by_location"][location_name] = {
                        **location_stats,
                        "visitas": location_visits,
                        "encontrados": location_encontrados,
                        "province": province
                    }
                    
                    # Aggregate by province
                    if province not in results["by_province"]:
                        results["by_province"][province] = {item: 0 for item in tracked_items}
                        results["by_province"][province]["visitas"] = 0
                        results["by_province"][province]["encontrados"] = 0
                    
                    for item in tracked_items:
                        results["by_province"][province][item] += location_stats[item]
                    results["by_province"][province]["visitas"] += location_visits
                    results["by_province"][province]["encontrados"] += location_encontrados
                    
                except Exception as e:
                    logger.error(f"Error processing location {location_name}: {str(e)}")
                    continue
            
            return results
        
        stats = await asyncio.to_thread(calculate_stats)
        return stats
    
    except Exception as e:
        logger.error(f"Error calculating statistics: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

# Include router
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
