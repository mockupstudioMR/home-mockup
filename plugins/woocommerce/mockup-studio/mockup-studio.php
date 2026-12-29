<?php
/**
 * Plugin Name: MockUp Studio Room Planner
 * Description: Lets your customers design their room with your own furniture and put it in the cart. Add it to a page with [mockup_studio].
 * Version: 1.0.0
 * Requires at least: 6.4
 * Requires PHP: 7.4
 * Requires Plugins: woocommerce
 * WC requires at least: 8.0
 * Author: MockUp Studio UG (haftungsbeschränkt)
 * Author URI: https://home-mockup.lovable.app
 * License: GPL-2.0-or-later
 * Text Domain: mockup-studio
 */

defined( 'ABSPATH' ) || exit;

const MOCKUP_STUDIO_VERSION = '1.0.0';
const MOCKUP_STUDIO_OPTION  = 'mockup_studio_key';
const MOCKUP_STUDIO_PAGE    = 100;

add_action( 'before_woocommerce_init', function () {
	if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
		\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
		\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', __FILE__, true );
	}
} );

/** The shop's key ("ms_" and 32 characters), or '' while it isn't set. */
function mockup_studio_key() {
	$key = (string) get_option( MOCKUP_STUDIO_OPTION, '' );
	return preg_match( '/^ms_[0-9a-f]{32}$/', $key ) ? $key : '';
}

add_shortcode( 'mockup_studio', function ( $atts ) {
	$atts = shortcode_atts( array( 'offset' => 0, 'title' => __( 'Design your room', 'mockup-studio' ) ), $atts, 'mockup_studio' );
	if ( ! mockup_studio_key() || ! function_exists( 'wc_get_cart_url' ) ) {
		return current_user_can( 'manage_woocommerce' ) ? '<p>' . esc_html__( 'Add your key under WooCommerce > Room planner to show the planner here.', 'mockup-studio' ) . '</p>' : '';
	}
	wp_enqueue_script( 'mockup-studio', plugins_url( 'mockup-embed.js', __FILE__ ), array(), MOCKUP_STUDIO_VERSION, true );
	return sprintf(
		'<div class="alignfull" data-mockup-key="%s" data-title="%s" data-offset="%d" data-api="%s" data-cart-url="%s"></div>',
		esc_attr( mockup_studio_key() ),
		esc_attr( $atts['title'] ),
		absint( $atts['offset'] ),
		esc_url( rest_url() ),
		esc_url( wc_get_cart_url() )
	);
} );

/* ---------- Product feed: public catalogue facts only, exactly what a visitor of the shop sees ---------- */

add_action( 'rest_api_init', function () {
	register_rest_route( 'mockup-studio/v1', '/feed', array(
		'methods'             => 'GET',
		'callback'            => 'mockup_studio_feed',
		'permission_callback' => '__return_true',
		'args'                => array( 'page' => array( 'default' => 1, 'sanitize_callback' => 'absint' ) ),
	) );
} );

function mockup_studio_feed( WP_REST_Request $request ) {
	if ( ! mockup_studio_key() || ! function_exists( 'wc_get_products' ) ) {
		return new WP_Error( 'mockup_studio_off', 'The room planner is not set up.', array( 'status' => 404 ) );
	}
	$page  = max( 1, (int) $request['page'] );
	$found = wc_get_products( array(
		'status' => 'publish', 'visibility' => 'catalog', 'type' => array( 'simple', 'variable' ),
		'limit' => MOCKUP_STUDIO_PAGE, 'page' => $page, 'paginate' => true, 'orderby' => 'ID', 'order' => 'ASC',
	) );
	return rest_ensure_response( array(
		'format'   => 'mockup-feed/1',
		'key'      => mockup_studio_key(),
		'plugin'   => MOCKUP_STUDIO_VERSION,
		'products' => array_values( array_filter( array_map( 'mockup_studio_product', $found->products ) ) ),
		'next'     => $page < $found->max_num_pages ? $page + 1 : null,
	) );
}

/** What goes in the cart: the product, or for one with options its first variation that is fully defined and can be bought. */
function mockup_studio_buyable( WC_Product $product ) {
	if ( ! $product->is_type( 'variable' ) ) {
		return $product->is_purchasable() ? $product : null;
	}
	$first = null;
	foreach ( $product->get_children() as $id ) {
		$v = wc_get_product( $id );
		// a variation with an open choice ("any colour") can't be added without asking the customer
		if ( ! $v || ! $v->is_purchasable() || in_array( '', $v->get_variation_attributes(), true ) ) {
			continue;
		}
		if ( $v->is_in_stock() ) {
			return $v;
		}
		$first = $first ? $first : $v;
	}
	return $first;
}

function mockup_studio_product( WC_Product $product ) {
	$buy = mockup_studio_buyable( $product );
	if ( ! $buy || post_password_required( $product->get_id() ) ) {
		return null;
	}
	$cm = static function ( $value ) {
		return is_numeric( $value ) && $value > 0 ? round( wc_get_dimension( (float) $value, 'cm' ), 1 ) : null;
	};
	$images = array_filter( array_map( static function ( $id ) {
		return wp_get_attachment_image_url( $id, 'large' );
	}, array_slice( array_unique( array_filter( array_merge( array( $buy->get_image_id(), $product->get_image_id() ), $product->get_gallery_image_ids() ) ) ), 0, 4 ) ) );
	// what the product page lists ("Width: 220 cm"): MockUp Studio reads a size written there with its unit
	$listed = '';
	foreach ( $product->get_attributes() as $attribute ) {
		if ( $attribute instanceof WC_Product_Attribute && $attribute->get_visible() ) {
			$listed .= ' ' . wc_attribute_label( $attribute->get_name(), $product ) . ': ' . $product->get_attribute( $attribute->get_name() ) . '.';
		}
	}
	$terms  = get_the_terms( $product->get_id(), 'product_cat' );
	return array(
		'id'          => (string) $product->get_id(),
		'cart_id'     => (string) $buy->get_id(),
		'name'        => wp_strip_all_tags( $product->get_name() ),
		'category'    => is_array( $terms ) ? implode( ' ', wp_list_pluck( $terms, 'name' ) ) : '',
		'description' => wp_strip_all_tags( $product->get_short_description() . ' ' . $product->get_description() . $listed ),
		'url'         => $product->get_permalink(),
		'price'       => (float) wc_get_price_to_display( $buy ),
		'currency'    => get_woocommerce_currency(),
		'images'      => array_values( $images ),
		'size_cm'     => array( 'w' => $cm( $buy->get_width() ), 'd' => $cm( $buy->get_length() ), 'h' => $cm( $buy->get_height() ) ),
		'in_stock'    => $buy->is_in_stock(),
	);
}

/* ---------- Settings: WooCommerce > Room planner ---------- */

add_action( 'admin_menu', function () {
	add_submenu_page( 'woocommerce', __( 'Room planner', 'mockup-studio' ), __( 'Room planner', 'mockup-studio' ), 'manage_woocommerce', 'mockup-studio', 'mockup_studio_settings' );
} );
add_action( 'admin_init', function () {
	register_setting( 'mockup_studio', MOCKUP_STUDIO_OPTION, array(
		'type'              => 'string',
		'sanitize_callback' => static function ( $value ) {
			$value = strtolower( trim( (string) $value ) );
			if ( '' !== $value && ! preg_match( '/^ms_[0-9a-f]{32}$/', $value ) ) {
				add_settings_error( MOCKUP_STUDIO_OPTION, 'key', __( 'That is not a MockUp Studio key. It starts with ms_ and has 35 characters.', 'mockup-studio' ) );
				return get_option( MOCKUP_STUDIO_OPTION, '' );
			}
			return $value;
		},
	) );
} );
// WordPress asks for manage_options to save; shop managers may set this one too
add_filter( 'option_page_capability_mockup_studio', static function () {
	return 'manage_woocommerce';
} );

function mockup_studio_settings() {
	?>
	<div class="wrap">
		<h1><?php esc_html_e( 'Room planner', 'mockup-studio' ); ?></h1>
		<?php settings_errors(); ?>
		<form method="post" action="options.php">
			<?php settings_fields( 'mockup_studio' ); ?>
			<table class="form-table"><tr>
				<th scope="row"><label for="mockup-key"><?php esc_html_e( 'Your MockUp Studio key', 'mockup-studio' ); ?></label></th>
				<td><input id="mockup-key" class="regular-text code" name="<?php echo esc_attr( MOCKUP_STUDIO_OPTION ); ?>" value="<?php echo esc_attr( mockup_studio_key() ); ?>" placeholder="ms_…">
				<p class="description"><?php esc_html_e( 'Copy it from your MockUp Studio shop dashboard, save, then press "Read my shop" there.', 'mockup-studio' ); ?></p></td>
			</tr></table>
			<?php submit_button(); ?>
		</form>
		<p><?php esc_html_e( 'Show the planner on any page with the shortcode [mockup_studio]. A full-width page template looks best.', 'mockup-studio' ); ?></p>
		<p><?php esc_html_e( 'The planner is a service by MockUp Studio, shown in a frame. It reads your public products and receives the email address of customers who save a room.', 'mockup-studio' ); ?></p>
	</div>
	<?php
}
